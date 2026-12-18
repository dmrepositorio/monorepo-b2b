import 'reflect-metadata';
import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { MetasController } from './metas.controller';
import { MetasService } from './metas.service';
import { TokenService } from '../../common/auth/token.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PERMISSOES } from '../admin/permissions.catalog';

const API_KEY = 'chave-de-teste';
const TOKEN_ADMIN = 'token-admin';
const TOKEN_GESTOR_VE = 'token-gestor-so-ve';
const TOKEN_VENDEDOR = 'token-vendedor';

describe('Metas dos vendedores (cadastro no B2B)', () => {
  let app: INestApplication;
  const tabela = new Map<string, { codvend: number; mes: string; valor: number }>();

  const prisma = {
    metas_vendedores: {
      findUnique: jest.fn(async ({ where }: any) => {
        const l = tabela.get(`${where.codvend_mes.codvend}:${where.codvend_mes.mes}`);
        return l ? { valor: l.valor } : null;
      }),
      findMany: jest.fn(async ({ where }: any) =>
        [...tabela.values()].filter(
          (l) =>
            (where.mes === undefined || l.mes === where.mes) &&
            (where.codvend === undefined || l.codvend === where.codvend),
        ),
      ),
      upsert: jest.fn(async ({ where, create }: any) => {
        const k = `${where.codvend_mes.codvend}:${where.codvend_mes.mes}`;
        tabela.set(k, { codvend: create.codvend, mes: create.mes, valor: create.valor });
      }),
      deleteMany: jest.fn(async ({ where }: any) => ({
        count: tabela.delete(`${where.codvend}:${where.mes}`) ? 1 : 0,
      })),
    },
    users: {
      findUnique: jest.fn(async ({ where }: { where: { id: bigint } }) => {
        const base = { released: true, email: 'x@exemplo.com', user_integrations: [] };
        if (where.id === 1n) return { ...base, id: 1n, name: 'Admin', role: 'admin', permissions: [] };
        if (where.id === 2n)
          return {
            ...base,
            id: 2n,
            name: 'Gestor',
            role: 'gestor',
            permissions: [{ permission: PERMISSOES.ADMIN_USUARIOS_VER }],
          };
        if (where.id === 3n)
          return {
            ...base,
            id: 3n,
            name: 'Vendedor',
            role: 'vendedor',
            permissions: [{ permission: PERMISSOES.DASHBOARD_VER }],
            user_integrations: [{ type: 'vendor', seller_code: 9 }],
          };
        return null;
      }),
    },
  };

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      if (token === TOKEN_ADMIN) return { sid: 's1', userId: 1n, codvend: null };
      if (token === TOKEN_GESTOR_VE) return { sid: 's2', userId: 2n, codvend: null };
      if (token === TOKEN_VENDEDOR) return { sid: 's3', userId: 3n, codvend: 9 };
      return null;
    }),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    const modulo = await Test.createTestingModule({
      controllers: [MetasController],
      providers: [
        MetasService,
        { provide: TokenService, useValue: tokens },
        { provide: PrismaService, useValue: prisma },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();
    app = modulo.createNestApplication({ logger: false });
    // Mesma fábrica de erros de main.ts: validação vira 400.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
        exceptionFactory: (erros) =>
          new BadRequestException(
            Object.fromEntries(erros.map((e) => [e.property, Object.values(e.constraints ?? {})])),
          ),
      }),
    );
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    tabela.clear();
    prisma.metas_vendedores.upsert.mockClear();
  });

  const com = (token: string | null, r: request.Test) =>
    (token ? r.set('Authorization', `Bearer ${token}`) : r).set('X-API-KEY', API_KEY);
  const http = () => request(app.getHttpServer());

  it('admin grava, lista e apaga a meta do mês', async () => {
    const put = await com(TOKEN_ADMIN, http().put('/dashboard/metas/9/2026-12'))
      .send({ valor: 150000.5 })
      .expect(200);
    expect(put.body.data).toEqual({ codvend: 9, mes: '2026-12', valor: 150000.5 });
    expect(prisma.metas_vendedores.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { codvend_mes: { codvend: 9, mes: '2026-12' } },
        create: expect.objectContaining({ alterado_por: 1n }),
      }),
    );

    const lista = await com(TOKEN_ADMIN, http().get('/dashboard/metas?mes=2026-12')).expect(200);
    expect(lista.body.data).toEqual([{ codvend: 9, mes: '2026-12', valor: 150000.5 }]);

    const del = await com(TOKEN_ADMIN, http().delete('/dashboard/metas/9/2026-12')).expect(200);
    expect(del.body.data).toEqual({ removida: true });
    expect(tabela.size).toBe(0);
  });

  it('quem só vê usuários lista, mas não grava', async () => {
    await com(TOKEN_GESTOR_VE, http().get('/dashboard/metas?codvend=9')).expect(200);
    await com(TOKEN_GESTOR_VE, http().put('/dashboard/metas/9/2026-12'))
      .send({ valor: 1 })
      .expect(403);
    expect(prisma.metas_vendedores.upsert).not.toHaveBeenCalled();
  });

  it('vendedor não lê nem grava metas pelo cadastro', async () => {
    await com(TOKEN_VENDEDOR, http().get('/dashboard/metas')).expect(403);
    await com(TOKEN_VENDEDOR, http().put('/dashboard/metas/9/2026-12')).send({ valor: 1 }).expect(403);
    await com(TOKEN_VENDEDOR, http().delete('/dashboard/metas/9/2026-12')).expect(403);
    expect(prisma.metas_vendedores.upsert).not.toHaveBeenCalled();
  });

  it('sem login: 401', async () => {
    await com(null, http().put('/dashboard/metas/9/2026-12')).send({ valor: 1 }).expect(401);
  });

  // Corpo inválido sai como 412 (convenção da API, ver HttpExceptionFilter);
  // mês e vendedor da rota, como 400.
  it.each([
    ['mês inválido', '/dashboard/metas/9/2026-13', { valor: 1 }, 400],
    ['mês sem zero', '/dashboard/metas/9/2026-1', { valor: 1 }, 400],
    ['vendedor zero', '/dashboard/metas/0/2026-12', { valor: 1 }, 400],
    ['valor negativo', '/dashboard/metas/9/2026-12', { valor: -1 }, 412],
    ['valor com 3 casas', '/dashboard/metas/9/2026-12', { valor: 1.234 }, 412],
    ['sem valor', '/dashboard/metas/9/2026-12', {}, 412],
  ])('recusa %s', async (_caso, rota, corpo, status) => {
    await com(TOKEN_ADMIN, http().put(rota)).send(corpo).expect(status);
    expect(prisma.metas_vendedores.upsert).not.toHaveBeenCalled();
  });

  it('valor() devolve null sem meta e o número gravado com meta', async () => {
    const svc = app.get(MetasService);
    expect(await svc.valor(9, '2026-12')).toBeNull();
    tabela.set('9:2026-12', { codvend: 9, mes: '2026-12', valor: 1234.56 });
    expect(await svc.valor(9, '2026-12')).toBe(1234.56);
  });
});
