import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CompanyController } from './company.controller';
import { CompanyService } from './company.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';

/**
 * Controle de acesso de GET /companies (B2B-17), com ApiKeyGuard e SessionGuard
 * globais de verdade e SankhyaRepository/Prisma/TokenService mocados.
 */
const API_KEY = 'chave-de-teste';
const TOKEN_VALIDO = 'token-sessao-ativa';
const TOKEN_BLOQUEADO = 'token-conta-bloqueada';

const EMPRESAS_MOCK = [
  {
    codemp: 1,
    nomefantasia: 'GOIÂNIA-GO',
    razaosocial: 'SOCIAL DISTRIBUIDORA LTDA',
    cgc: '01784496000102',
  },
  {
    codemp: 2,
    nomefantasia: 'FILIAL MT',
    razaosocial: 'SOCIAL DISTRIBUIDORA FILIAL MT LTDA',
    cgc: '01784496000285',
  },
];

describe('GET /companies (B2B-17)', () => {
  let app: INestApplication;

  const repo = {
    listarEmpresas: jest.fn(async () => EMPRESAS_MOCK),
  };

  const usuarios: Record<string, { id: bigint; released: boolean }> = {
    [TOKEN_VALIDO]: { id: 10n, released: true },
    [TOKEN_BLOQUEADO]: { id: 11n, released: false },
  };

  const prisma = {
    users: {
      findUnique: jest.fn(async ({ where }: any) => {
        const u = Object.values(usuarios).find((x) => x.id === where.id);
        if (!u) return null;
        return {
          id: u.id,
          name: 'Cliente Teste',
          email: 'cliente@exemplo.com',
          role: 'company',
          released: u.released,
          permissions: [],
          user_integrations: [],
        };
      }),
    },
  };

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      const u = usuarios[token];
      return u ? { sid: `sid-${token}`, userId: u.id, codvend: null } : null;
    }),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;

    const modulo = await Test.createTestingModule({
      controllers: [CompanyController],
      providers: [
        CompanyService,
        { provide: SankhyaRepository, useValue: repo },
        { provide: PrismaService, useValue: prisma },
        { provide: TokenService, useValue: tokens },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    app = modulo.createNestApplication({ logger: false });
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    repo.listarEmpresas.mockClear();
  });

  const http = () => request(app.getHttpServer());

  it('sem X-API-KEY responde 401 e não consulta o ERP', async () => {
    const res = await http().get('/companies').expect(401);

    expect(res.body.status).toBe('unauthorized');
    expect(res.body.error).toBe('X-API-KEY não encontrado.');
    expect(repo.listarEmpresas).not.toHaveBeenCalled();
  });

  it('com X-API-KEY e sem sessão responde 401 e não expõe CNPJ, razao_social nem codemp', async () => {
    const res = await http()
      .get('/companies')
      .set('X-API-KEY', API_KEY)
      .expect(401);

    const texto = JSON.stringify(res.body);
    expect(res.body.status).toBe('unauthorized');
    expect(res.body.error).toBe('Faça login para continuar.');
    expect(texto).not.toContain('01784496000102');
    expect(texto).not.toContain('razao_social');
    expect(texto).not.toContain('codemp');
    expect(repo.listarEmpresas).not.toHaveBeenCalled();
  });

  it('com X-API-KEY e token inválido/expirado responde 401', async () => {
    await http()
      .get('/companies')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', 'Bearer token-invalido')
      .expect(401);

    expect(repo.listarEmpresas).not.toHaveBeenCalled();
  });

  it('com X-API-KEY e conta bloqueada responde 403', async () => {
    await http()
      .get('/companies')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_BLOQUEADO}`)
      .expect(403);

    expect(repo.listarEmpresas).not.toHaveBeenCalled();
  });

  it('com X-API-KEY e sessão válida responde 200 com a lista de empresas', async () => {
    const res = await http()
      .get('/companies')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_VALIDO}`)
      .expect(200);

    expect(repo.listarEmpresas).toHaveBeenCalledTimes(1);
    expect(res.body).toEqual({
      status: 'success',
      data: {
        empresas: [
          {
            codemp: 1,
            nome: 'GOIÂNIA-GO',
            razao_social: 'SOCIAL DISTRIBUIDORA LTDA',
            cnpj: '01784496000102',
          },
          {
            codemp: 2,
            nome: 'FILIAL MT',
            razao_social: 'SOCIAL DISTRIBUIDORA FILIAL MT LTDA',
            cnpj: '01784496000285',
          },
        ],
      },
    });
  });
});
