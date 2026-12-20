import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CustomerController } from './customer.controller';
import { CustomerService } from './customer.service';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import type { ConsultaLR, LinhaLR } from '../erp-gateway/load-records.service';
import { UserPayloadBuilder } from '../auth/user-payload.builder';
import { ClientesGravacaoService } from '../erp-gateway/clientes-gravacao.service';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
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

/** Linha como o loadRecords devolve (texto; vazio vira null). */
const LINHA_BASE: LinhaLR = {
  CODPARC: '1770',
  NOMEPARC: 'A A SOUZA AUTO PEÇAS',
  RAZAOSOCIAL: 'A A SOUZA COMÉRCIO DE AUTO PEÇAS LTDA',
  CGC_CPF: '02611095000105',
  EMAIL: 'contato@souza.com.br',
  EMAILNFE: null,
  CEP: '74000000',
  TIPPESSOA: 'J',
  ATIVO: 'S',
  CLIENTE: 'S',
  FORNECEDOR: 'N',
  CODVEND: '414',
  CODTAB: '1',
  CODREG: '1',
  CODCID: null,
  CODEND: null,
  CODBAI: null,
  NUMEND: '10',
  COMPLEMENTO: null,
  TELEFONE: '62999990000',
  IDENTINSCESTAD: null,
};

describe('GET /customers/lista e busca de clientes (API Gateway, loadRecords)', () => {
  let app: INestApplication;
  /** Cada leitura de clientes: a consulta, o início e a quantidade. */
  const faixas: { c: ConsultaLR; inicio: number; quantidade: number }[] = [];
  let resposta: { linhas: LinhaLR[]; temMais: boolean };

  const lr = {
    disponivel: true,
    faixa: jest.fn(async (c: ConsultaLR, inicio: number, quantidade: number) => {
      faixas.push({ c, inicio, quantidade });
      return resposta;
    }),
    // Vendedor 414 não é promotor (TIPVEND 'V').
    primeiro: jest.fn(async () => ({ CODVEND: '414', TIPVEND: 'V' })),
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
    carteira_vendedores: { findUnique: jest.fn(async () => null) },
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
        UserPayloadBuilder,
        AcessoService,
        {
          provide: ClientesErpService,
          useFactory: () => new ClientesErpService(prisma as any, lr as any),
        },
        { provide: ClientesGravacaoService, useValue: {} },
        { provide: ClientesEntregaService, useValue: {} },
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
    faixas.length = 0;
    resposta = { linhas: [LINHA_BASE], temMais: false };
    lr.faixa.mockClear();
  });

  const get = (path: string) =>
    request(app.getHttpServer())
      .get(path)
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN}`);

  const ultima = () => faixas[faixas.length - 1];
  const valores = (c: ConsultaLR) => (c.parametros ?? []).map((p) => p.valor);

  it('lista paginada lê a faixa da página pedida, restrita à carteira do vendedor', async () => {
    resposta = { linhas: [LINHA_BASE], temMais: true };
    const res = await get('/customers/lista?pagina=3&limit=50&ativo=todos').expect(200);

    expect(res.body.status).toBe('success');
    // O ERP não conta: com mais páginas, o total é um a mais que o lido.
    expect(res.body.data).toMatchObject({
      total: 102,
      total_exato: false,
      pagina: 3,
      limit: 50,
      total_paginas: 3,
    });
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0]).toMatchObject({ codparc: 1770, codvend: 414, ativo: true });

    const { c, inicio, quantidade } = ultima();
    expect(inicio).toBe(100);
    expect(quantidade).toBe(50);
    expect(c.entidade).toBe('Parceiro');
    expect(c.expressao).toContain('(this.CODVEND = ? OR this.CODASSESSOR = ?)');
    expect(c.expressao).not.toContain('AD_');
    expect(valores(c)).toEqual([414, 414]);
  });

  it('última página: total exato', async () => {
    const res = await get('/customers/lista?pagina=1&limit=50').expect(200);
    expect(res.body.data).toMatchObject({ total: 1, total_exato: true, total_paginas: 1 });
  });

  it('busca textual: palavras sem acento, por parâmetro, em nome ou cidade', async () => {
    await get('/customers/lista?search=souza%20pe%C3%A7as&pagina=2&limit=50').expect(200);

    const { c, inicio } = ultima();
    expect(inicio).toBe(50);
    expect(c.expressao).toContain('TRANSLATE(UPPER(');
    expect(c.expressao).toContain('this.CODCID IN (SELECT C.CODCID FROM TSICID C');
    expect(c.expressao).not.toMatch(/SOUZA|PECAS/);
    expect(valores(c)).toEqual(expect.arrayContaining(['%SOUZA%', '%PECAS%']));
  });

  it('busca numérica curta: CODPARC exato (primeiro) ou trecho do CGC_CPF', async () => {
    await get('/customers/lista?search=1770').expect(200);

    const { c } = ultima();
    expect(c.expressao).toContain('(this.CODPARC = ? OR this.CGC_CPF LIKE ?)');
    expect(valores(c)).toEqual(expect.arrayContaining([1770, '%1770%']));
    expect(c.ordem.startsWith('CASE WHEN this.CODPARC = 1770 THEN 0 ELSE 1 END')).toBe(true);
  });

  it('busca por CNPJ formatado usa só os dígitos e não força CODPARC', async () => {
    await get('/customers/lista?search=02.611.095/0001-05').expect(200);

    const { c } = ultima();
    expect(c.expressao).toContain('this.CGC_CPF LIKE ?');
    expect(c.expressao).not.toContain('this.CODPARC = ?');
    expect(valores(c)).toContain('%02611095000105%');
  });

  it('filtros de situação, tipo (PF), e-mail e ordenação por código', async () => {
    await get('/customers/lista?ativo=N&tipo=F&com_email=true&ordem=cod').expect(200);

    const { c } = ultima();
    expect(c.expressao).toContain("this.ATIVO = 'N'");
    expect(c.expressao).toContain("this.TIPPESSOA = 'F'");
    expect(c.expressao).toContain('TRIM(this.EMAIL) IS NOT NULL');
    expect(c.ordem).toBe('this.CODPARC ASC');
  });

  it('GET /customers legado continua devolvendo array e aceita limit e pagina', async () => {
    const res = await get('/customers?search=auto&limit=100&pagina=2').expect(200);

    expect(Array.isArray(res.body.data)).toBe(true);
    expect(ultima()).toMatchObject({ inicio: 100, quantidade: 100 });
  });

  it('GET /customers/seller/:codvend?propria=true baixa só a carteira própria', async () => {
    const res = await get('/customers/seller/414?limit=5000&propria=true').expect(200);

    expect(Array.isArray(res.body.data)).toBe(true);
    const { c, quantidade } = ultima();
    expect(quantidade).toBe(5000);
    expect(c.expressao).toContain('(this.CODVEND = ? OR this.CODASSESSOR = ?)');
  });

  it('vendedor não lista a carteira de outro vendedor (403, sem ir ao ERP)', async () => {
    await get('/customers/seller/999').expect(403);
    expect(lr.faixa).not.toHaveBeenCalled();
  });

  it('Sao Paulo e São Paulo geram a mesma consulta', async () => {
    await get('/customers/lista?search=Sao%20Paulo').expect(200);
    const semAcento = ultima().c;
    await get('/customers/lista?search=S%C3%A3o%20Paulo').expect(200);
    const comAcento = ultima().c;

    expect(semAcento).toEqual(comAcento);
    expect(valores(semAcento)).toEqual(expect.arrayContaining(['%SAO%', '%PAULO%']));
  });

  it('cidade sem cliente devolve lista vazia sem erro em GET /customers/lista', async () => {
    resposta = { linhas: [], temMais: false };

    const res = await get('/customers/lista?search=Atlantida').expect(200);

    expect(res.body.status).toBe('success');
    expect(res.body.data).toEqual({
      items: [],
      total: 0,
      total_exato: true,
      pagina: 1,
      limit: 50,
      total_paginas: 1,
    });
  });

  it('cidade sem cliente em GET /customers mantém 404 sem erro interno (contrato PDV/app)', async () => {
    resposta = { linhas: [], temMais: false };

    await get('/customers?search=Atlantida').expect(404);
  });

  it('busca por cidade fica entre parênteses e não fura o filtro da carteira', async () => {
    await get('/customers/lista?search=An%C3%A1polis').expect(200);
    const { c } = ultima();
    expect(c.expressao).toMatch(
      /AND \(this\.CODVEND = \? OR this\.CODASSESSOR = \?\) AND \(\(.* LIKE \?\) OR this\.CODCID IN \(SELECT/,
    );
  });
});
