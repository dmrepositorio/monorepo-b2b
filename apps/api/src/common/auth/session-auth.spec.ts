import 'reflect-metadata';
import { Controller, Get, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ApiKeyGuard } from '../guards/api-key.guard';
import { HttpExceptionFilter } from '../filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../interceptors/response-wrap.interceptor';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthController } from '../../modules/auth/auth.controller';
import { AuthService } from '../../modules/auth/auth.service';
import { PERMISSOES } from '../../modules/admin/permissions.catalog';
import { TokenService } from './token.service';
import { SessionGuard, derivarSessao } from './session.guard';
import {
  Autenticado,
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from './session.decorator';
import { AcessoService } from './acesso.service';
import { ClientesErpService } from '../../modules/erp-gateway/clientes-erp.service';

const API_KEY = 'chave-teste-sessao';

@Controller('teste-guard')
class ProbeController {
  @Get('publica')
  publica() {
    return { ok: true };
  }

  @Autenticado()
  @Get('sessao')
  sessao(@UsuarioLogado() usuario: Sessao) {
    return usuario;
  }

  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @Get('pedidos-criar')
  pedidosCriar(@UsuarioLogado() usuario: Sessao) {
    return {
      perfil: usuario.perfil,
      codparc: usuario.codparc,
      codvend: usuario.codvend,
      codvendSessao: usuario.codvendSessao,
      origemPedido: usuario.origemPedido,
      podeAjustarPreco: usuario.podeAjustarPreco,
    };
  }
}

type SessaoRow = {
  id: string;
  user_id: bigint;
  created_at: Date;
  last_used_at: Date;
  ended_at: Date | null;
  codvend: number | null;
  token_hash: string;
  dados: unknown;
};

describe('SessionGuard, derivarSessao, @UsuarioLogado e revogação no logout', () => {
  let app: INestApplication;
  let tokens: TokenService;
  const sessoes = new Map<string, SessaoRow>();

  const usuariosBanco: Record<string, any> = {
    '10': {
      id: 10n,
      name: 'Empresa Exemplo Ltda',
      email: 'empresa.exemplo@teste.invalid',
      role: 'empresa',
      released: true,
      permissions: [
        { permission: PERMISSOES.PEDIDOS_VER },
        { permission: PERMISSOES.PEDIDOS_CRIAR },
        { permission: PERMISSOES.NEGOCIACOES_VER },
      ],
      user_integrations: [
        { type: 'company', seller_code: 301, erp_sync_id: '1001' },
        // Mesmo que exista vínculo residual de vendedor no banco, papel empresa não o herda.
        { type: 'vendor', seller_code: 999, erp_sync_id: '99' },
      ],
    },
    '20': {
      id: 20n,
      name: 'Vendedor Exemplo',
      email: 'vendedor.exemplo@teste.invalid',
      role: 'vendedor',
      released: true,
      permissions: [
        { permission: PERMISSOES.PEDIDOS_VER },
        { permission: PERMISSOES.PEDIDOS_CRIAR },
        { permission: PERMISSOES.NEGOCIACOES_VER },
      ],
      user_integrations: [
        { type: 'vendor', seller_code: 301, erp_sync_id: '55' },
        // Mesmo que exista vínculo residual de empresa, vendedor não fica preso a codparc.
        { type: 'company', seller_code: null, erp_sync_id: '1001' },
      ],
    },
    '30': {
      id: 30n,
      name: 'Admin Sem Vinculo',
      email: 'admin.exemplo@teste.invalid',
      role: 'admin',
      released: true,
      permissions: [],
      user_integrations: [],
    },
    '40': {
      id: 40n,
      name: 'Conta Bloqueada',
      email: 'bloqueado@teste.invalid',
      role: 'empresa',
      released: false,
      permissions: [{ permission: PERMISSOES.PEDIDOS_CRIAR }],
      user_integrations: [{ type: 'company', seller_code: 301, erp_sync_id: '1002' }],
    },
  };

  const prisma = {
    users: {
      findUnique: jest.fn(async ({ where }: { where: { id: number | bigint } }) => {
        return usuariosBanco[String(where.id)] ?? null;
      }),
    },
    user_sessions: {
      create: jest.fn(async ({ data }: { data: SessaoRow }) => {
        sessoes.set(data.id, { ...data, ended_at: null });
        return data;
      }),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: {
            token_hash?: string;
            ended_at?: null;
            last_used_at?: { gt: Date };
            created_at?: { gt: Date };
          };
          data: { last_used_at: Date };
        }) => {
          const encontrada = [...sessoes.values()].find(
            (s) =>
              s.token_hash === where.token_hash &&
              s.ended_at === null &&
              (!where.last_used_at || s.last_used_at > where.last_used_at.gt) &&
              (!where.created_at || s.created_at > where.created_at.gt),
          );
          if (!encontrada) {
            const err = new Error('Record not found') as Error & { code: string };
            err.code = 'P2025';
            throw err;
          }
          encontrada.last_used_at = data.last_used_at;
          return {
            id: encontrada.id,
            user_id: encontrada.user_id,
            codvend: encontrada.codvend,
          };
        },
      ),
      updateMany: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; ended_at: null };
          data: { ended_at: Date };
        }) => {
          const row = sessoes.get(where.id);
          if (row && row.ended_at === null) {
            row.ended_at = data.ended_at;
            return { count: 1 };
          }
          return { count: 0 };
        },
      ),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
        const row = sessoes.get(where.id);
        return row ? { dados: row.dados } : null;
      }),
    },
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;

    const modulo = await Test.createTestingModule({
      controllers: [ProbeController, AuthController],
      providers: [
        TokenService,
        { provide: AuthService, useValue: {} },
        { provide: PrismaService, useValue: prisma },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    tokens = modulo.get(TokenService);
    app = modulo.createNestApplication({ logger: false });
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    sessoes.clear();
  });

  it('deriva papel, codparc, codvend, origemPedido e podeAjustarPreco apenas do banco no SessionGuard', async () => {
    const tokenEmpresa = await tokens.assinar(10n, 301);
    const resEmpresa = await request(app.getHttpServer())
      .get('/teste-guard/pedidos-criar?codparc=9999&seller_id=777')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${tokenEmpresa}`)
      .expect(200);

    expect(resEmpresa.body.data).toEqual({
      perfil: 'empresa',
      codparc: 1001,
      codvend: null,
      codvendSessao: 301,
      origemPedido: 'empresa',
      podeAjustarPreco: false,
    });

    const tokenVendedor = await tokens.assinar(20n, 301);
    const resVendedor = await request(app.getHttpServer())
      .get('/teste-guard/pedidos-criar?codparc=1001&seller_id=777')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${tokenVendedor}`)
      .expect(200);

    expect(resVendedor.body.data).toEqual({
      perfil: 'vendedor',
      codparc: null,
      codvend: 301,
      codvendSessao: 301,
      origemPedido: 'vendedor',
      podeAjustarPreco: true,
    });

    const tokenAdmin = await tokens.assinar(30n, null);
    const resAdmin = await request(app.getHttpServer())
      .get('/teste-guard/pedidos-criar')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .expect(200);

    expect(resAdmin.body.data).toEqual({
      perfil: 'admin',
      codparc: null,
      codvend: null,
      codvendSessao: null,
      origemPedido: null,
      podeAjustarPreco: false,
    });
  });

  it('recusa requisição sem token (401) e conta bloqueada released=false (403)', async () => {
    await request(app.getHttpServer())
      .get('/teste-guard/sessao')
      .set('X-API-KEY', API_KEY)
      .expect(401);

    const tokenBloqueado = await tokens.assinar(40n, 301);
    await request(app.getHttpServer())
      .get('/teste-guard/sessao')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${tokenBloqueado}`)
      .expect(403);
  });

  it('derivarSessao falha fechado para papel desconhecido e vendedor sem codvendSessao', () => {
    const desconhecido = derivarSessao({
      sid: 'sid-1',
      codvendSessao: 301,
      usuario: {
        id: 50n,
        name: 'Perfil Desconhecido',
        email: 'desconhecido@teste.invalid',
        role: 'desconhecido',
        permissions: [],
        user_integrations: [
          { type: 'vendor', seller_code: 301, erp_sync_id: '1' },
          { type: 'company', seller_code: 301, erp_sync_id: '1001' },
        ],
      },
    });
    expect(desconhecido.codparc).toBeNull();
    expect(desconhecido.origemPedido).toBeNull();
    expect(desconhecido.podeAjustarPreco).toBe(false);

    const vendedorSemSessao = derivarSessao({
      sid: 'sid-2',
      codvendSessao: null,
      usuario: {
        id: 51n,
        name: 'Vendedor Sem Codigo',
        email: 'vendedor.sem@teste.invalid',
        role: 'vendedor',
        permissions: [],
        user_integrations: [{ type: 'vendor', seller_code: 301, erp_sync_id: null }],
      },
    });
    expect(vendedorSemSessao.origemPedido).toBeNull();
    expect(vendedorSemSessao.podeAjustarPreco).toBe(false);
  });

  it('revogação no logout: após POST /gateway/logout o mesmo token retorna 401 em rotas protegidas e públicas', async () => {
    const token = await tokens.assinar(10n, 301);

    // Antes do logout: sessão válida.
    await request(app.getHttpServer())
      .get('/gateway/me')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // Logout encerra a sessão em user_sessions (ended_at preenchido).
    const logoutRes = await request(app.getHttpServer())
      .post('/gateway/logout')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(logoutRes.body.data).toEqual({ encerrada: true });

    // Depois do logout: mesmo token não é mais aceito em rota protegida.
    await request(app.getHttpServer())
      .get('/gateway/me')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${token}`)
      .expect(401);

    // Nem em rota pública quando enviado no Authorization.
    await request(app.getHttpServer())
      .get('/teste-guard/publica')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('AcessoService falha fechado para papel desconhecido em vendedor, cliente e pedido', async () => {
    const clientesErp = {
      daCarteira: jest.fn(async () => true),
      endereco: jest.fn(async () => null),
      pedido: jest.fn(async () => null),
    };
    const acesso = new AcessoService(clientesErp as unknown as ClientesErpService);
    const sessaoDesconhecida: Sessao = {
      id: 99,
      sid: 'sid-desconhecida',
      nome: 'Desconhecido',
      email: 'x@teste.invalid',
      perfil: 'desconhecido' as any,
      codvendSessao: 301,
      codvend: null,
      codparc: null,
      codemp: null,
      origemPedido: null,
      podeAjustarPreco: false,
      permissoes: [],
    };

    expect(() => acesso.vendedor(sessaoDesconhecida, 301)).toThrow();
    expect(() => acesso.vendedorParaNegociacoes(sessaoDesconhecida, 301)).toThrow();
    expect(() => acesso.origemPedido(sessaoDesconhecida)).toThrow();
    expect(() => acesso.exigirPodeAjustarPreco(sessaoDesconhecida)).toThrow();
    await expect(acesso.exigirCliente(sessaoDesconhecida, 1001)).rejects.toThrow();
    await expect(acesso.exigirPedido(sessaoDesconhecida, 88001)).rejects.toThrow();
    expect(clientesErp.daCarteira).not.toHaveBeenCalled();
    expect(clientesErp.pedido).not.toHaveBeenCalled();
  });
});
