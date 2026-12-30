import 'reflect-metadata';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AdminPanelController } from './admin.controller';
import { AdminPanelService } from './admin-panel.service';
import { AdminFichasService } from './admin-fichas.service';
import { PrismaService } from '../../prisma/prisma.service';
import { TokenService } from '../../common/auth/token.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { PERMISSOES } from './permissions.catalog';

/**
 * Fichas de visita (#60). A lista do painel vem enxuta (sem as fotos, só a
 * contagem) e o detalhe traz as fotos; o acesso exige a permissão
 * `admin.fichas.ver`.
 */

const quando = new Date('2026-07-10T13:00:00.000Z');

const registroBase = {
  id: 1n,
  seller_code: 7,
  seller_name: 'Vendedor Sete',
  codigo_cliente: '0001',
  regiao: 'Centro',
  cidade: 'Belo Horizonte',
  cnpj: '12345678000190',
  telefone_fixo: '3133334444',
  celular: '31999990000',
  email: 'cliente@exemplo.com',
  responsavel_financeiro: 'Fulano',
  tipo_cadastro: 'novo',
  contrato_social: true,
  observacoes: 'cliente novo',
  created_at: quando,
};

describe('Fichas de visita — serviço (#60)', () => {
  const findMany = jest.fn();
  const findUnique = jest.fn();
  const prisma = { visit_registrations: { findMany, findUnique } };
  const storage = { url: jest.fn(async (key: string) => `https://fichas/${key}`) };
  const service = new AdminFichasService(prisma as unknown as PrismaService, storage as never);

  beforeEach(() => jest.clearAllMocks());

  it('a lista vem enxuta: traz a contagem de fotos e não as fotos', async () => {
    findMany.mockResolvedValue([{ ...registroBase, _count: { fotos: 3 } }]);

    const linhas = await service.fichas({});

    // Pediu a contagem, não as fotos.
    const arg = findMany.mock.calls[0][0];
    expect(arg.include).toEqual({ _count: { select: { fotos: true } } });
    expect(arg.include.fotos).toBeUndefined();

    expect(linhas[0]).toMatchObject({
      id: 1,
      vendedor: { codvend: 7, nome: 'Vendedor Sete' },
      cnpj: '12345678000190',
      fotos_count: 3,
    });
    expect((linhas[0] as Record<string, unknown>).fotos).toBeUndefined();
    expect(storage.url).not.toHaveBeenCalled();
  });

  it('o detalhe traz as fotos com url e mime', async () => {
    findUnique.mockResolvedValue({
      ...registroBase,
      fotos: [{ id: 9n, object_key: 'f/9.jpg', mime: 'image/jpeg', bytes: 1234 }],
    });

    const ficha = await service.ficha(1);

    expect(findUnique.mock.calls[0][0].include).toEqual({ fotos: true });
    expect(ficha.fotos).toHaveLength(1);
    expect(ficha.fotos[0]).toMatchObject({ url: 'https://fichas/f/9.jpg', mime: 'image/jpeg' });
    expect(ficha.email).toBe('cliente@exemplo.com');
  });

  it('a lista filtra por período, vendedor e CNPJ', async () => {
    const todas = [
      // Casa os três filtros.
      {
        ...registroBase,
        id: 1n,
        seller_code: 7,
        cnpj: '12345678000190',
        created_at: new Date('2026-07-10T12:00:00'),
        _count: { fotos: 1 },
      },
      // Outro vendedor.
      {
        ...registroBase,
        id: 2n,
        seller_code: 9,
        cnpj: '12345678000190',
        created_at: new Date('2026-07-10T12:00:00'),
        _count: { fotos: 0 },
      },
      // Outro CNPJ.
      {
        ...registroBase,
        id: 3n,
        seller_code: 7,
        cnpj: '99999999000100',
        created_at: new Date('2026-07-10T12:00:00'),
        _count: { fotos: 0 },
      },
      // Fora do período.
      {
        ...registroBase,
        id: 4n,
        seller_code: 7,
        cnpj: '12345678000190',
        created_at: new Date('2026-06-30T12:00:00'),
        _count: { fotos: 0 },
      },
    ];
    // O mock aplica o `where` recebido, como o Prisma faria: a prova mostra que
    // só voltam fichas compatíveis, não só que o where foi montado.
    findMany.mockImplementation(async ({ where }: { where: Record<string, any> }) =>
      todas.filter((r) => {
        if (where.seller_code !== undefined && r.seller_code !== where.seller_code) return false;
        if (where.cnpj?.startsWith && !r.cnpj.startsWith(where.cnpj.startsWith)) return false;
        if (where.created_at?.gte && r.created_at < where.created_at.gte) return false;
        if (where.created_at?.lt && r.created_at >= where.created_at.lt) return false;
        return true;
      }),
    );

    const linhas = await service.fichas({
      seller_code: 7,
      cnpj: '12.345',
      de: '2026-07-01',
      ate: '2026-07-31',
    });

    // Só a ficha que casa os três filtros.
    expect(linhas.map((l) => l.id)).toEqual([1]);
    // E o where montado: CNPJ só dígitos e período inclusivo ("< dia seguinte").
    const where = findMany.mock.calls[0][0].where;
    expect(where.cnpj).toEqual({ startsWith: '12345' });
    expect(where.created_at.gte).toEqual(new Date('2026-07-01T00:00:00'));
    expect(where.created_at.lt).toEqual(new Date('2026-08-01T00:00:00'));
  });
});

describe('Fichas de visita — acesso (#60)', () => {
  const API_KEY = 'chave-de-teste';
  const TOKEN_ADMIN = 'token-fichas-ver';
  const TOKEN_SEM_PERMISSAO = 'token-sem-permissao';

  let app: INestApplication;

  const painel = {
    fichas: jest.fn(async () => []),
    ficha: jest.fn(async () => ({ id: 1, fotos: [] })),
  };

  const prisma = {
    users: {
      findUnique: jest.fn(async ({ where }: { where: { id: bigint } }) => {
        const permissoes = where.id === 1n ? [PERMISSOES.ADMIN_FICHAS_VER] : [];
        return {
          id: where.id,
          name: 'Operador',
          email: 'op@exemplo.com',
          role: 'user',
          released: true,
          permissions: permissoes.map((permission) => ({ permission })),
          user_integrations: [],
        };
      }),
    },
  };

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      if (token === TOKEN_ADMIN) return { sid: 'sid-admin', userId: 1n, codvend: null };
      if (token === TOKEN_SEM_PERMISSAO) return { sid: 'sid-sem', userId: 2n, codvend: null };
      return null;
    }),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    const modulo = await Test.createTestingModule({
      controllers: [AdminPanelController],
      providers: [
        { provide: AdminPanelService, useValue: {} },
        { provide: AdminFichasService, useValue: painel },
        { provide: PrismaService, useValue: prisma },
        { provide: TokenService, useValue: tokens },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();
    app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => jest.clearAllMocks());

  const http = () => request(app.getHttpServer());

  it('nega sem permissão: lista e detalhe dão 403 e não chamam o serviço', async () => {
    await http()
      .get('/admin/visit-registrations')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_SEM_PERMISSAO}`)
      .expect(403);
    await http()
      .get('/admin/visit-registrations/1')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_SEM_PERMISSAO}`)
      .expect(403);
    expect(painel.fichas).not.toHaveBeenCalled();
    expect(painel.ficha).not.toHaveBeenCalled();
  });

  it('nega sem permissão, mas com a permissão responde 200', async () => {
    await http()
      .get('/admin/visit-registrations')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_ADMIN}`)
      .expect(200);
    await http()
      .get('/admin/visit-registrations/1')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_ADMIN}`)
      .expect(200);
    expect(painel.fichas).toHaveBeenCalledTimes(1);
    expect(painel.ficha).toHaveBeenCalledTimes(1);
  });
});
