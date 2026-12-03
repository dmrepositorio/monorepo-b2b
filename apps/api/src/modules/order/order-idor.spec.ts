import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { OrderController } from './order.controller';
import { OrderService } from './order.service';
import { OrderCreateThrottlerGuard } from './order-create-throttler.guard';
import { SankhyaService } from '../sankhya/sankhya.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { SettingsService } from '../settings/settings.service';
import { AcessoService } from '../../common/auth/acesso.service';
import { TokenService } from '../../common/auth/token.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { AuditInterceptor } from '../../common/interceptors/audit.interceptor';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PERMISSOES } from '../admin/permissions.catalog';

const API_KEY = 'chave-teste-b2b-23';

type UsuarioMock = {
  token: string;
  sid: string;
  id: bigint;
  name: string;
  email: string;
  role: string;
  codvendSessao: number | null;
  codparc: number | null;
  permissions: string[];
};

const USUARIOS: Record<string, UsuarioMock> = {
  empresaA: {
    token: 'token-empresa-a',
    sid: 'sid-empresa-a',
    id: 101n,
    name: 'Empresa Ficticia Alpha LTDA',
    email: 'alpha@exemplo.invalid',
    role: 'empresa',
    codvendSessao: 501,
    codparc: 10001,
    permissions: [PERMISSOES.PEDIDOS_VER, PERMISSOES.PEDIDOS_CRIAR],
  },
  empresaB: {
    token: 'token-empresa-b',
    sid: 'sid-empresa-b',
    id: 102n,
    name: 'Empresa Ficticia Beta LTDA',
    email: 'beta@exemplo.invalid',
    role: 'empresa',
    codvendSessao: 502,
    codparc: 20002,
    permissions: [PERMISSOES.PEDIDOS_VER, PERMISSOES.PEDIDOS_CRIAR],
  },
  vendedorA: {
    token: 'token-vendedor-a',
    sid: 'sid-vendedor-a',
    id: 201n,
    name: 'Vendedor Ficticio Um',
    email: 'vendedor1@exemplo.invalid',
    role: 'vendedor',
    codvendSessao: 501,
    codparc: null,
    permissions: [PERMISSOES.PEDIDOS_VER, PERMISSOES.PEDIDOS_CRIAR],
  },
  vendedorB: {
    token: 'token-vendedor-b',
    sid: 'sid-vendedor-b',
    id: 202n,
    name: 'Vendedor Ficticio Dois',
    email: 'vendedor2@exemplo.invalid',
    role: 'vendedor',
    codvendSessao: 502,
    codparc: null,
    permissions: [PERMISSOES.PEDIDOS_VER, PERMISSOES.PEDIDOS_CRIAR],
  },
  gestor: {
    token: 'token-gestor',
    sid: 'sid-gestor',
    id: 301n,
    name: 'Gestor Ficticio',
    email: 'gestor@exemplo.invalid',
    role: 'gestor',
    codvendSessao: null,
    codparc: null,
    permissions: [PERMISSOES.PEDIDOS_VER],
  },
  desconhecido: {
    token: 'token-desconhecido',
    sid: 'sid-desconhecido',
    id: 401n,
    name: 'Perfil Desconhecido',
    email: 'desconhecido@exemplo.invalid',
    role: 'externo',
    codvendSessao: 501,
    codparc: null,
    permissions: [PERMISSOES.PEDIDOS_VER, PERMISSOES.PEDIDOS_CRIAR],
  },
};

type PedidoMock = {
  nunota: number;
  numnota: number | null;
  dtneg: string;
  codparc: number;
  nomeparc: string;
  vlrnota: number;
  statusnota: string;
  pendente: string;
  codtipoper: number;
  codemp: number;
  codvend: number;
  ad_offline: string | null;
  dtfatur: string | null;
  tipmov: string;
  carteiraCodvend: number;
};

function criarPedidosIniciais(): Map<number, PedidoMock> {
  return new Map<number, PedidoMock>([
    [
      900001,
      {
        nunota: 900001,
        numnota: null,
        dtneg: '2026-12-01',
        codparc: 10001,
        nomeparc: 'EMPRESA FICTICIA ALPHA',
        vlrnota: 250,
        statusnota: 'A',
        pendente: 'S',
        codtipoper: 1000,
        codemp: 1,
        codvend: 501,
        ad_offline: 'S',
        dtfatur: null,
        tipmov: 'P',
        carteiraCodvend: 501,
      },
    ],
    [
      900002,
      {
        nunota: 900002,
        numnota: null,
        dtneg: '2026-12-01',
        codparc: 20002,
        nomeparc: 'EMPRESA FICTICIA BETA',
        vlrnota: 480,
        statusnota: 'A',
        pendente: 'S',
        codtipoper: 1000,
        codemp: 1,
        codvend: 502,
        ad_offline: 'S',
        dtfatur: null,
        tipmov: 'P',
        carteiraCodvend: 502,
      },
    ],
    [
      900003,
      {
        nunota: 900003,
        numnota: null,
        dtneg: '2026-12-01',
        codparc: 10001,
        nomeparc: 'EMPRESA FICTICIA ALPHA',
        vlrnota: 320,
        statusnota: 'A',
        pendente: 'S',
        codtipoper: 1008,
        codemp: 1,
        codvend: 501,
        ad_offline: 'S',
        dtfatur: null,
        tipmov: 'P',
        carteiraCodvend: 501,
      },
    ],
    [
      // Cliente mudou da carteira 501 para a 502, mas o pedido antigo guarda CODVEND 501.
      900004,
      {
        nunota: 900004,
        numnota: null,
        dtneg: '2026-11-28',
        codparc: 30003,
        nomeparc: 'EMPRESA FICTICIA TRANSFERIDA',
        vlrnota: 190,
        statusnota: 'A',
        pendente: 'S',
        codtipoper: 1008,
        codemp: 1,
        codvend: 501,
        ad_offline: 'S',
        dtfatur: null,
        tipmov: 'P',
        carteiraCodvend: 502,
      },
    ],
    [
      // Pedido já confirmado normalmente (DTFATUR preenchida e AD_OFFLINE limpa).
      900005,
      {
        nunota: 900005,
        numnota: 12345,
        dtneg: '2026-12-01',
        codparc: 10001,
        nomeparc: 'EMPRESA FICTICIA ALPHA',
        vlrnota: 600,
        statusnota: 'A',
        pendente: 'N',
        codtipoper: 1000,
        codemp: 1,
        codvend: 501,
        ad_offline: null,
        dtfatur: '2026-12-01',
        tipmov: 'P',
        carteiraCodvend: 501,
      },
    ],
    [
      // Pedido confirmado no ERP com DTFATUR preenchida, mesmo com AD_OFFLINE residual 'S'.
      900006,
      {
        nunota: 900006,
        numnota: 12346,
        dtneg: '2026-12-01',
        codparc: 10001,
        nomeparc: 'EMPRESA FICTICIA ALPHA',
        vlrnota: 710,
        statusnota: 'A',
        pendente: 'N',
        codtipoper: 1000,
        codemp: 1,
        codvend: 501,
        ad_offline: 'S',
        dtfatur: '2026-12-01',
        tipmov: 'P',
        carteiraCodvend: 501,
      },
    ],
    [
      // Pedido comum em aberto no ERP (não é rascunho: AD_OFFLINE = null, DTFATUR = null).
      900007,
      {
        nunota: 900007,
        numnota: null,
        dtneg: '2026-12-01',
        codparc: 10001,
        nomeparc: 'EMPRESA FICTICIA ALPHA',
        vlrnota: 510,
        statusnota: 'A',
        pendente: 'S',
        codtipoper: 1000,
        codemp: 1,
        codvend: 501,
        ad_offline: null,
        dtfatur: null,
        tipmov: 'P',
        carteiraCodvend: 501,
      },
    ],
    [
      // Documento que não é pedido (TIPMOV = 'V') do próprio CODPARC 10001.
      900008,
      {
        nunota: 900008,
        numnota: 99999,
        dtneg: '2026-12-01',
        codparc: 10001,
        nomeparc: 'EMPRESA FICTICIA ALPHA',
        vlrnota: 1000,
        statusnota: 'L',
        pendente: 'N',
        codtipoper: 1100,
        codemp: 1,
        codvend: 501,
        ad_offline: 'S',
        dtfatur: null,
        tipmov: 'V',
        carteiraCodvend: 501,
      },
    ],
  ]);
}

const ITEM_MOCK = {
  sequencia: 1,
  codprod: 55001,
  descrprod: 'PECA FICTICIA TESTE',
  referencia: 'REF-001',
  qtdneg: 2,
  vlrunit: 125,
  vlrtot: 250,
  codvol: 'PC',
  precobase: 125,
  percdesc: 0,
  vlrdesc: 0,
  fator: 1,
};

describe('B2B-23 — Autorização e proteção contra IDOR de escrita em /orders/:nunota', () => {
  let app: INestApplication;
  let pedidos: Map<number, PedidoMock>;
  const sqls: string[] = [];

  const sankhya = {
    usuario: 'INTEGRACAO_TESTE',
    query: jest.fn(async (sql: string) => {
      sqls.push(sql);
      if (/from TGFITE/i.test(sql)) {
        return [ITEM_MOCK];
      }
      return [];
    }),
    queryFirst: jest.fn(async (sql: string) => {
      sqls.push(sql);

      // Checagem de posse em AcessoService.exigirPedido
      if (/from tgfcab c/i.test(sql) && /as da_carteira/i.test(sql)) {
        const matchNunota = sql.match(/c\.nunota\s*=\s*(\d+)/i);
        const nunota = matchNunota ? Number(matchNunota[1]) : 0;
        const pedido = pedidos.get(nunota);
        if (!pedido) return null;
        if (/c\.tipmov\s*=\s*'P'/i.test(sql) && pedido.tipmov !== 'P') {
          return null;
        }
        const matchVend = sql.match(/p\.CODVEND\s*=\s*(\d+)/i);
        const codvendSessao = matchVend ? Number(matchVend[1]) : 0;
        return {
          codvend: pedido.codvend,
          codparc: pedido.codparc,
          da_carteira: codvendSessao > 0 && pedido.carteiraCodvend === codvendSessao ? 1 : 0,
        };
      }

      // Checagem de cliente na carteira em AcessoService.exigirCliente
      if (/from tgfpar p/i.test(sql) && /where p\.codparc\s*=/i.test(sql)) {
        const matchParc = sql.match(/p\.codparc\s*=\s*(\d+)/i);
        const matchVend = sql.match(/p\.CODVEND\s*=\s*(\d+)/i);
        const codparc = matchParc ? Number(matchParc[1]) : 0;
        const codvend = matchVend ? Number(matchVend[1]) : 0;
        const dono = [...pedidos.values()].find(
          (p) => p.codparc === codparc && p.carteiraCodvend === codvend,
        );
        return dono ? { codparc } : null;
      }

      // SankhyaRepository.findPedidoByNunota
      if (/from TGFCAB c/i.test(sql) && /c\.NUNOTA\s*=\s*(\d+)/i.test(sql)) {
        const matchNunota = sql.match(/c\.NUNOTA\s*=\s*(\d+)/i);
        const nunota = matchNunota ? Number(matchNunota[1]) : 0;
        const pedido = pedidos.get(nunota);
        if (!pedido || pedido.tipmov !== 'P') return null;
        return { ...pedido, qtd_itens: 1 };
      }

      // SankhyaRepository.findItemNota
      if (/from TGFITE i/i.test(sql)) {
        return {
          codprod: ITEM_MOCK.codprod,
          codvol: ITEM_MOCK.codvol,
          qtdneg: ITEM_MOCK.qtdneg,
          vlrunit: ITEM_MOCK.vlrunit,
          precobase: ITEM_MOCK.precobase,
          percdesc: ITEM_MOCK.percdesc,
          fator: ITEM_MOCK.fator,
        };
      }

      // SankhyaRepository.pedidoExigePix
      if (/from TGFCAB c/i.test(sql) && /TGFTPV/i.test(sql)) {
        return { exige_pix: 0 };
      }

      return null;
    }),
    invoke: jest.fn(async (service: string, body: any) => {
      if (service === 'DatasetSP.removeRecord') {
        const nunota = Number(body?.pks?.[0]?.NUNOTA);
        pedidos.delete(nunota);
      }
      return {};
    }),
    invokeCom: jest.fn(async () => ({})),
    saveRecord: jest.fn(async () => ({})),
    executarBotao: jest.fn(async () => ({})),
  };

  const usuariosPorId = new Map<bigint, UsuarioMock>(
    Object.values(USUARIOS).map((u) => [u.id, u]),
  );
  const usuariosPorToken = new Map<string, UsuarioMock>(
    Object.values(USUARIOS).map((u) => [u.token, u]),
  );

  const orderSubmissions = new Map<string, { uuid: string; nunota: number | null; revisao: number }>();

  const prisma = {
    users: {
      findUnique: jest.fn(async ({ where }: { where: { id: bigint } }) => {
        const u = usuariosPorId.get(BigInt(where.id));
        if (!u) return null;
        return {
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          released: true,
          permissions: u.permissions.map((permission) => ({ permission })),
          user_integrations: [
            ...(u.codparc
              ? [{ type: 'company', seller_code: u.codvendSessao, erp_sync_id: String(u.codparc) }]
              : []),
            ...(u.role === 'vendedor'
              ? [{ type: 'vendor', seller_code: u.codvendSessao, erp_sync_id: '1' }]
              : []),
          ],
        };
      }),
    },
    order_submissions: {
      create: jest.fn(async ({ data }: { data: { uuid: string } }) => {
        if (orderSubmissions.has(data.uuid)) {
          throw new Error('Unique constraint failed');
        }
        const row = { uuid: data.uuid, nunota: null, revisao: 0 };
        orderSubmissions.set(data.uuid, row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: { where: { uuid: string } }) => {
        return orderSubmissions.get(where.uuid) ?? null;
      }),
      update: jest.fn(async () => ({})),
      deleteMany: jest.fn(async ({ where }: { where: { nunota?: number; uuid?: string } }) => {
        for (const [k, v] of orderSubmissions.entries()) {
          if (where.nunota != null && v.nunota === where.nunota) orderSubmissions.delete(k);
          if (where.uuid != null && k === where.uuid && v.nunota === null) orderSubmissions.delete(k);
        }
        return { count: 1 };
      }),
    },
    mercadopago_orders: {
      findUnique: jest.fn(async () => null),
      upsert: jest.fn(async () => ({})),
    },
    mercadopago_payments: {
      findFirst: jest.fn(async () => null),
    },
  };

  const settings = {
    codtipvendasMercadoPagoConfigurados: jest.fn(async () => new Set()),
    codtipvendaMercadoPago: jest.fn(async () => null),
    credenciaisMercadoPago: jest.fn(async () => ({
      ativo: false,
      modo: 'teste',
      cnpj_teste: null,
      meios_disponiveis: { cartao: false, pix: false, boleto: false },
    })),
  };

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      const u = usuariosPorToken.get(token);
      if (!u) return null;
      return { sid: u.sid, userId: Number(u.id), codvend: u.codvendSessao };
    }),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;

    const modulo = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'default', limit: 12_000, ttl: 60_000 }]),
      ],
      controllers: [OrderController],
      providers: [
        OrderService,
        OrderCreateThrottlerGuard,
        SankhyaRepository,
        AcessoService,
        { provide: SankhyaService, useValue: sankhya },
        { provide: SettingsService, useValue: settings },
        { provide: TokenService, useValue: tokens },
        { provide: PrismaService, useValue: prisma },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
        { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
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
    pedidos = criarPedidosIniciais();
    orderSubmissions.clear();
    sqls.length = 0;
    sankhya.query.mockClear();
    sankhya.queryFirst.mockClear();
    sankhya.invoke.mockClear();
    sankhya.invokeCom.mockClear();
    sankhya.saveRecord.mockClear();
    sankhya.executarBotao.mockClear();
    prisma.order_submissions.deleteMany.mockClear();
  });

  const auth = (token: string) => ({
    'X-API-KEY': API_KEY,
    Authorization: `Bearer ${token}`,
  });

  const esperarNenhumaEscrita = () => {
    expect(sankhya.invoke).not.toHaveBeenCalled();
    expect(sankhya.invokeCom).not.toHaveBeenCalled();
    expect(sankhya.saveRecord).not.toHaveBeenCalled();
    expect(sankhya.executarBotao).not.toHaveBeenCalled();
    expect(prisma.order_submissions.deleteMany).not.toHaveBeenCalled();
  };

  describe('Cross-tenant (cliente A tentando operar em pedido do cliente B)', () => {
    it('DELETE /orders/:nunota de outro codparc devolve 403 neutro e mantém pedido intacto', async () => {
      const res = await request(app.getHttpServer())
        .delete('/orders/900002')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);

      expect(res.body.error).toBe('Acesso negado.');
      esperarNenhumaEscrita();
      expect(pedidos.has(900002)).toBe(true);
    });

    it('PATCH /orders/:nunota/itens de outro codparc devolve 403 neutro e não altera o pedido', async () => {
      const res = await request(app.getHttpServer())
        .patch('/orders/900002/itens')
        .set(auth(USUARIOS.empresaA.token))
        .send({ sequencia: 1, quantidade: 5 })
        .expect(403);

      expect(res.body.error).toBe('Acesso negado.');
      esperarNenhumaEscrita();
    });

    it('DELETE /orders/:nunota/itens/:seq de outro codparc devolve 403 neutro e não remove item', async () => {
      const res = await request(app.getHttpServer())
        .delete('/orders/900002/itens/1')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);

      expect(res.body.error).toBe('Acesso negado.');
      esperarNenhumaEscrita();
    });

    it('POST /orders/:nunota/confirmar de outro codparc devolve 403 neutro e não confirma o pedido', async () => {
      const res = await request(app.getHttpServer())
        .post('/orders/900002/confirmar')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);

      expect(res.body.error).toBe('Acesso negado.');
      esperarNenhumaEscrita();
    });

    it('GET /orders/:nunota e POST /orders/:nunota/pix de outro codparc devolvem o mesmo 403 neutro', async () => {
      const getRes = await request(app.getHttpServer())
        .get('/orders/900002')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);
      const pixRes = await request(app.getHttpServer())
        .post('/orders/900002/pix')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);

      expect(getRes.body.error).toBe('Acesso negado.');
      expect(pixRes.body.error).toBe('Acesso negado.');
      esperarNenhumaEscrita();
    });

    it('nunota inexistente e documento TIPMOV <> P devolvem o mesmo 403 neutro (sem oráculo de existência)', async () => {
      const resInexistente = await request(app.getHttpServer())
        .delete('/orders/999999')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);
      const resNotaFiscal = await request(app.getHttpServer())
        .delete('/orders/900008')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);

      expect(resInexistente.body.error).toBe('Acesso negado.');
      expect(resNotaFiscal.body.error).toBe('Acesso negado.');
      esperarNenhumaEscrita();
      expect(pedidos.has(900008)).toBe(true);

      const sqlPosse = sqls.find((s) => /as da_carteira/i.test(s))!;
      expect(sqlPosse).toContain("and c.tipmov = 'P'");
    });

    it('POST /orders com uuid vazado de outro cliente devolve 403 e não descarta o rascunho alheio', async () => {
      const uuidAlheio = randomUUID();
      orderSubmissions.set(uuidAlheio, {
        uuid: uuidAlheio,
        nunota: 900002,
        revisao: 1,
      });

      const res = await request(app.getHttpServer())
        .post('/orders')
        .set(auth(USUARIOS.empresaA.token))
        .send({
          uuid: uuidAlheio,
          revisao: 2,
          codparc: 10001,
          codvend: 501,
          codemp: 1,
          codtipvenda: 60,
          itens: [{ codprod: 55001, quantidade: 2 }],
        })
        .expect(403);

      expect(res.body.error).toBe('Acesso negado.');
      esperarNenhumaEscrita();
      expect(pedidos.has(900002)).toBe(true);
    });
  });

  describe('Próprio rascunho da conta de cliente (fluxo legítimo preservado)', () => {
    it('DELETE /orders/:nunota do próprio rascunho devolve 200, chama removeRecord e solta o uuid', async () => {
      orderSubmissions.set('uuid-proprio', { uuid: 'uuid-proprio', nunota: 900001, revisao: 0 });

      const res = await request(app.getHttpServer())
        .delete('/orders/900001')
        .set(auth(USUARIOS.empresaA.token))
        .expect(200);

      expect(res.body.status).toBe('success');
      expect(res.body.data).toEqual({ nunota: 900001, excluido: true });
      expect(sankhya.invoke).toHaveBeenCalledWith('DatasetSP.removeRecord', {
        entityName: 'CabecalhoNota',
        standAlone: false,
        pks: [{ NUNOTA: '900001' }],
      });
      expect(prisma.order_submissions.deleteMany).toHaveBeenCalledWith({
        where: { nunota: 900001 },
      });
      expect(pedidos.has(900001)).toBe(false);
    });

    it('PATCH /orders/:nunota/itens no próprio rascunho devolve 200', async () => {
      const res = await request(app.getHttpServer())
        .patch('/orders/900001/itens')
        .set(auth(USUARIOS.empresaA.token))
        .send({ sequencia: 1, quantidade: 4 })
        .expect(200);

      expect(res.body.status).toBe('success');
      expect(sankhya.invokeCom).toHaveBeenCalledWith(
        'CACSP.incluirAlterarItemNota',
        expect.anything(),
      );
    });

    it('DELETE /orders/:nunota/itens/:seq no próprio rascunho devolve 200', async () => {
      const res = await request(app.getHttpServer())
        .delete('/orders/900001/itens/1')
        .set(auth(USUARIOS.empresaA.token))
        .expect(200);

      expect(res.body.status).toBe('success');
      expect(sankhya.invokeCom).toHaveBeenCalledWith(
        'CACSP.excluirItemNota',
        expect.anything(),
      );
    });

    it('POST /orders/:nunota/confirmar no próprio rascunho TOP 1000 devolve 200 e confirma no ERP', async () => {
      const res = await request(app.getHttpServer())
        .post('/orders/900001/confirmar')
        .set(auth(USUARIOS.empresaA.token))
        .expect(200);

      expect(res.body.status).toBe('success');
      expect(sankhya.invokeCom).toHaveBeenCalledWith(
        'CACSP.confirmarNota',
        expect.anything(),
      );
      expect(sankhya.saveRecord).toHaveBeenCalledWith(
        'CabecalhoNota',
        { AD_OFFLINE: '' },
        { NUNOTA: 900001 },
      );
    });
  });

  describe('Perfil vendedor (carteira vs fora da carteira)', () => {
    it('vendedor fora da carteira recebe 403 nos 4 endpoints de escrita sem alterar o pedido', async () => {
      await request(app.getHttpServer())
        .delete('/orders/900002')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(403);
      await request(app.getHttpServer())
        .patch('/orders/900002/itens')
        .set(auth(USUARIOS.vendedorA.token))
        .send({ sequencia: 1, quantidade: 3 })
        .expect(403);
      await request(app.getHttpServer())
        .delete('/orders/900002/itens/1')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(403);
      await request(app.getHttpServer())
        .post('/orders/900002/confirmar')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(403);

      esperarNenhumaEscrita();
      expect(pedidos.has(900002)).toBe(true);
    });

    it('vendedor perde escrita quando cliente sai da carteira mesmo com TGFCAB.CODVEND antigo, mas mantém GET histórico', async () => {
      await request(app.getHttpServer())
        .delete('/orders/900004')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(403);
      await request(app.getHttpServer())
        .patch('/orders/900004/itens')
        .set(auth(USUARIOS.vendedorA.token))
        .send({ sequencia: 1, quantidade: 3 })
        .expect(403);
      await request(app.getHttpServer())
        .delete('/orders/900004/itens/1')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(403);
      await request(app.getHttpServer())
        .post('/orders/900004/confirmar')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(403);

      esperarNenhumaEscrita();
      expect(pedidos.has(900004)).toBe(true);

      // Leitura histórica continua permitida para o vendedor que vendeu o pedido.
      const resGet = await request(app.getHttpServer())
        .get('/orders/900004')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(200);
      expect(resGet.body.data.nunota).toBe(900004);
    });

    it('vendedor consegue operar nos 4 endpoints de escrita para cliente da própria carteira', async () => {
      await request(app.getHttpServer())
        .patch('/orders/900003/itens')
        .set(auth(USUARIOS.vendedorA.token))
        .send({ sequencia: 1, quantidade: 3 })
        .expect(200);

      await request(app.getHttpServer())
        .delete('/orders/900003/itens/1')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(200);

      await request(app.getHttpServer())
        .post('/orders/900003/confirmar')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(200);

      const resDel = await request(app.getHttpServer())
        .delete('/orders/900003')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(200);

      expect(resDel.body.data).toEqual({ nunota: 900003, excluido: true });
      expect(pedidos.has(900003)).toBe(false);
    });
  });

  describe('Restrição a rascunho (recusa pedido já confirmado com DTFATUR ou pedido comum em aberto)', () => {
    it('recusa DELETE e demais escritas em pedido já enviado (DTFATUR preenchida e AD_OFFLINE vazia)', async () => {
      const chamadas = [
        () => request(app.getHttpServer()).delete('/orders/900005'),
        () =>
          request(app.getHttpServer())
            .patch('/orders/900005/itens')
            .send({ sequencia: 1, quantidade: 2 }),
        () => request(app.getHttpServer()).delete('/orders/900005/itens/1'),
        () => request(app.getHttpServer()).post('/orders/900005/confirmar'),
      ];
      for (const chamar of chamadas) {
        const res = await chamar().set(auth(USUARIOS.empresaA.token)).expect(400);
        expect(res.body.error).toContain('já foi enviado');
      }
      esperarNenhumaEscrita();
      expect(pedidos.has(900005)).toBe(true);
    });

    it('recusa DELETE e demais escritas quando DTFATUR está preenchida mesmo com AD_OFFLINE ainda S', async () => {
      const chamadas = [
        () => request(app.getHttpServer()).delete('/orders/900006'),
        () =>
          request(app.getHttpServer())
            .patch('/orders/900006/itens')
            .send({ sequencia: 1, quantidade: 2 }),
        () => request(app.getHttpServer()).delete('/orders/900006/itens/1'),
        () => request(app.getHttpServer()).post('/orders/900006/confirmar'),
      ];
      for (const chamar of chamadas) {
        const res = await chamar().set(auth(USUARIOS.empresaA.token)).expect(400);
        expect(res.body.error).toContain('já foi enviado');
      }
      esperarNenhumaEscrita();
      expect(pedidos.has(900006)).toBe(true);

      const sqlPedido = sqls.find((s) => /to_char\(c\.DTFATUR/i.test(s));
      expect(sqlPedido).toBeDefined();
    });

    it('recusa DELETE em pedido comum em aberto no ERP (AD_OFFLINE vazia, DTFATUR vazia)', async () => {
      const res = await request(app.getHttpServer())
        .delete('/orders/900007')
        .set(auth(USUARIOS.empresaA.token))
        .expect(400);

      expect(res.body.error).toContain('já foi enviado');
      esperarNenhumaEscrita();
      expect(pedidos.has(900007)).toBe(true);
    });
  });

  describe('Gates de autenticação, permissão e fail-closed', () => {
    it('recusa chamada sem Bearer token com 401', async () => {
      await request(app.getHttpServer())
        .delete('/orders/900001')
        .set('X-API-KEY', API_KEY)
        .expect(401);

      esperarNenhumaEscrita();
    });

    it('recusa gestor sem permissão pedidos.criar com 403 nos 4 endpoints de escrita', async () => {
      await request(app.getHttpServer())
        .delete('/orders/900001')
        .set(auth(USUARIOS.gestor.token))
        .expect(403);
      await request(app.getHttpServer())
        .patch('/orders/900001/itens')
        .set(auth(USUARIOS.gestor.token))
        .send({ sequencia: 1, quantidade: 2 })
        .expect(403);
      await request(app.getHttpServer())
        .delete('/orders/900001/itens/1')
        .set(auth(USUARIOS.gestor.token))
        .expect(403);
      await request(app.getHttpServer())
        .post('/orders/900001/confirmar')
        .set(auth(USUARIOS.gestor.token))
        .expect(403);

      esperarNenhumaEscrita();
    });

    it('falha fechado (403) para perfil desconhecido', async () => {
      const res = await request(app.getHttpServer())
        .delete('/orders/900001')
        .set(auth(USUARIOS.desconhecido.token))
        .expect(403);

      expect(res.body.error).toBe('Acesso negado.');
      esperarNenhumaEscrita();
    });
  });
});
