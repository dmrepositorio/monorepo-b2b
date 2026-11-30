import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CustomerController } from './customer.controller';
import { CustomerService } from './customer.service';
import { SankhyaService } from '../sankhya/sankhya.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { UserPayloadBuilder } from '../auth/user-payload.builder';
import { AcessoService } from '../../common/auth/acesso.service';
import { TokenService } from '../../common/auth/token.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PERMISSOES } from '../admin/permissions.catalog';

const API_KEY = 'chave-de-teste';
const TOKEN = 'token-vendedor';

const PARCEIRO_BASE = {
  codparc: 1770,
  nomeparc: 'A A SOUZA AUTO PEÇAS',
  razaosocial: 'A A SOUZA COMÉRCIO DE AUTO PEÇAS LTDA',
  cgc_cpf: '02611095000105',
  email: 'contato@souza.com.br',
  cep: '74000000',
  tippessoa: 'J',
  ativo: 'S',
  cliente: 'S',
  fornecedor: 'N',
  codvend: 414,
  codtab: 1,
  codreg: 1,
  codcid: null,
  codend: null,
  codbai: null,
  numend: 10,
  complemento: null,
  telefone: '62999990000',
  identinscestad: null,
};

describe('GET /customers/lista e busca de clientes sem limite de 50', () => {
  let app: INestApplication;
  const sqls: string[] = [];

  const sankhya = {
    query: jest.fn(async (sql: string) => {
      sqls.push(sql);
      return [PARCEIRO_BASE];
    }),
    queryFirst: jest.fn(async (sql: string) => {
      sqls.push(sql);
      return { total: 1092 };
    }),
  };

  const prisma = {
    users: {
      findUnique: jest.fn(async () => ({
        id: 1n,
        name: 'Beneval Silva',
        email: 'beneval@exemplo.com',
        role: 'vendedor',
        released: true,
        permissions: [{ permission: PERMISSOES.CLIENTES_VER }],
        user_integrations: [{ type: 'vendor', seller_code: 414 }],
      })),
    },
  };

  const tokens = {
    renovar: jest.fn(async (token: string) =>
      token === TOKEN ? { sid: 'sid-beneval', userId: 1n, codvend: 414 } : null,
    ),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;

    const modulo = await Test.createTestingModule({
      controllers: [CustomerController],
      providers: [
        CustomerService,
        SankhyaRepository,
        UserPayloadBuilder,
        AcessoService,
        { provide: SankhyaService, useValue: sankhya },
        { provide: TokenService, useValue: tokens },
        { provide: PrismaService, useValue: prisma },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    sqls.length = 0;
    sankhya.query.mockClear();
    sankhya.queryFirst.mockClear();
  });

  const get = (path: string) =>
    request(app.getHttpServer())
      .get(path)
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN}`);

  it('lista paginada devolve total real, total_paginas e offset da página pedida', async () => {
    const res = await get('/customers/lista?pagina=3&limit=50&ativo=todos').expect(200);

    expect(res.body.status).toBe('success');
    expect(res.body.data).toMatchObject({
      total: 1092,
      pagina: 3,
      limit: 50,
      total_paginas: 22,
    });
    expect(res.body.data.items).toHaveLength(1);

    const sqlCount = sqls.find((s) => /select count\(1\)/i.test(s))!;
    const sqlLista = sqls.find((s) => /offset 100 rows fetch next 50 rows only/i.test(s))!;
    expect(sqlCount).toContain('AD_PROMOTOR = 414');
    expect(sqlLista).toContain('offset 100 rows fetch next 50 rows only');
  });

  it('busca textual ignora acentos e aceita múltiplas palavras fora de ordem', async () => {
    await get('/customers/lista?search=souza%20pe%C3%A7as&pagina=2&limit=50').expect(200);

    const sqlLista = sqls.find((s) => /offset 50 rows fetch next 50 rows only/i.test(s))!;
    expect(sqlLista).toContain("translate(upper(nvl(razaosocial, '') || ' ' || nvl(nomeparc, ''))");
    expect(sqlLista).toContain("like '%SOUZA%'");
    expect(sqlLista).toContain("like '%PECAS%'");
  });

  it('busca numérica curta combina CODPARC exato (primeiro) e trecho de CGC_CPF', async () => {
    await get('/customers/lista?search=1770').expect(200);

    const sqlLista = sqls.find((s) => /fetch next 50 rows only/i.test(s))!;
    expect(sqlLista).toContain("(codparc = 1770 or cgc_cpf like '%1770%')");
    expect(sqlLista).toContain('case when codparc = 1770 then 0 else 1 end');
  });

  it('busca por CNPJ formatado remove pontuação e não força CODPARC', async () => {
    await get('/customers/lista?search=02.611.095/0001-05').expect(200);

    const sqlLista = sqls.find((s) => /fetch next 50 rows only/i.test(s))!;
    expect(sqlLista).toContain("cgc_cpf like '%02611095000105%'");
    expect(sqlLista).not.toContain('codparc =');
  });

  it('aplica filtros de tipo (PF/PJ), e-mail e ordenação no SQL', async () => {
    await get('/customers/lista?ativo=N&tipo=F&com_email=true&ordem=cod').expect(200);

    const sqlLista = sqls.find((s) => /fetch next 50 rows only/i.test(s))!;
    expect(sqlLista).toContain("ativo = 'N'");
    expect(sqlLista).toContain("tippessoa = 'F'");
    expect(sqlLista).toContain('trim(email) is not null');
    expect(sqlLista).toContain('order by codparc asc');
  });

  it('GET /customers legado continua devolvendo array e aceita limit e pagina', async () => {
    const res = await get('/customers?search=auto&limit=100&pagina=2').expect(200);

    expect(Array.isArray(res.body.data)).toBe(true);
    const sql = sqls[0];
    expect(sql).toContain('offset 100 rows fetch next 100 rows only');
  });

  it('GET /customers/seller/:codvend?propria=true baixa apenas a carteira própria (sem expandir promotor)', async () => {
    const res = await get('/customers/seller/414?limit=5000&propria=true').expect(200);

    expect(Array.isArray(res.body.data)).toBe(true);
    const sql = sqls[0];
    expect(sql).toContain(
      '(TGFPAR.CODVEND = 414 or TGFPAR.CODASSESSOR = 414 or TGFPAR.AD_PROMOTOR = 414)',
    );
    expect(sql).not.toContain("TIPVEND = 'P'");
  });
});
