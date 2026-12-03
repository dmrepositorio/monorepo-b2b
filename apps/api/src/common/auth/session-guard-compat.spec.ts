import 'reflect-metadata';
import { Controller, Get, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { SessionGuard } from './session.guard';
import {
  Autenticado,
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from './session.decorator';
import { TokenService } from './token.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PERMISSOES } from '../../modules/admin/permissions.catalog';

/**
 * B4: Garante que carregar `users.documento` no `SessionGuard` (guard global)
 * não altera o comportamento de rotas fora do Mercado Pago:
 * - rota pública sem token segue passando;
 * - rota pública com token expirado segue dando 401;
 * - vendedor sem `documento` segue autenticando e acessando rotas de pedido;
 * - admin sem `documento` segue liberado sem depender de user_permissions;
 * - conta bloqueada (`released: false`) segue respondendo 403.
 */

@Controller('compat-b4')
class RotasComunsController {
  @Get('publica')
  publica() {
    return { ok: true };
  }

  @Get('autenticada')
  @Autenticado()
  autenticada(@UsuarioLogado() usuario: Sessao) {
    return {
      id: usuario.id,
      perfil: usuario.perfil,
      codvend: usuario.codvend,
      documento: usuario.documento,
    };
  }

  @Get('permissao')
  @RequirePermission(PERMISSOES.PEDIDOS_VER)
  permissao(@UsuarioLogado() usuario: Sessao) {
    return { perfil: usuario.perfil, permissoes: usuario.permissoes };
  }
}

describe('SessionGuard — compatibilidade das outras rotas com users.documento (B4)', () => {
  let app: INestApplication;

  const usuariosPorId: Record<string, any> = {
    '1': {
      id: BigInt(1),
      name: 'Vendedor Sem Documento',
      email: 'vendedor@social.com.br',
      documento: null,
      role: 'vendedor',
      released: true,
      permissions: [{ permission: PERMISSOES.PEDIDOS_VER }],
      user_integrations: [{ type: 'vendor', seller_code: 12, erp_sync_id: '55' }],
    },
    '2': {
      id: BigInt(2),
      name: 'Admin Sem Documento',
      email: 'admin@social.com.br',
      documento: null,
      role: 'admin',
      released: true,
      permissions: [],
      user_integrations: [],
    },
    '3': {
      id: BigInt(3),
      name: 'Conta Bloqueada',
      email: 'bloq@social.com.br',
      documento: '22740455000186',
      role: 'empresa',
      released: false,
      permissions: [{ permission: PERMISSOES.PEDIDOS_VER }],
      user_integrations: [{ type: 'company', seller_code: 12, erp_sync_id: '900' }],
    },
  };

  const sessoes: Record<string, { sid: string; userId: bigint; codvend: number | null }> = {
    'tok-vendedor': { sid: 'sid-1', userId: BigInt(1), codvend: 12 },
    'tok-admin': { sid: 'sid-2', userId: BigInt(2), codvend: null },
    'tok-bloqueada': { sid: 'sid-3', userId: BigInt(3), codvend: 12 },
  };

  const prismaMock = {
    users: {
      findUnique: jest.fn(async ({ where }: any) => usuariosPorId[String(where.id)] ?? null),
    },
  };

  const tokenMock = {
    renovar: jest.fn(async (tok: string) => sessoes[tok] ?? null),
  };

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      controllers: [RotasComunsController],
      providers: [
        { provide: PrismaService, useValue: prismaMock },
        { provide: TokenService, useValue: tokenMock },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    app = modulo.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    prismaMock.users.findUnique.mockClear();
  });

  it('rota pública sem token passa sem consultar users', async () => {
    const res = await request(app.getHttpServer())
      .get('/compat-b4/publica')
      .expect(200);
    expect(res.body).toEqual({ ok: true });
    expect(prismaMock.users.findUnique).not.toHaveBeenCalled();
  });

  it('rota pública com token vencido/inválido continua devolvendo 401', async () => {
    await request(app.getHttpServer())
      .get('/compat-b4/publica')
      .set('Authorization', 'Bearer tok-invalido')
      .expect(401);
  });

  it('vendedor sem documento continua acessando rotas autenticadas e com permissão em 1 única query em users', async () => {
    const res = await request(app.getHttpServer())
      .get('/compat-b4/autenticada')
      .set('Authorization', 'Bearer tok-vendedor')
      .expect(200);

    expect(res.body).toEqual({
      id: 1,
      perfil: 'vendedor',
      codvend: 12,
      documento: null,
    });
    // Custo B4: nenhuma query extra além do único findUnique em users já existente.
    expect(prismaMock.users.findUnique).toHaveBeenCalledTimes(1);

    await request(app.getHttpServer())
      .get('/compat-b4/permissao')
      .set('Authorization', 'Bearer tok-vendedor')
      .expect(200);
  });

  it('admin sem documento continua passando por rotas com permissão e conta bloqueada continua 403', async () => {
    await request(app.getHttpServer())
      .get('/compat-b4/permissao')
      .set('Authorization', 'Bearer tok-admin')
      .expect(200);

    await request(app.getHttpServer())
      .get('/compat-b4/permissao')
      .set('Authorization', 'Bearer tok-bloqueada')
      .expect(403);
  });
});
