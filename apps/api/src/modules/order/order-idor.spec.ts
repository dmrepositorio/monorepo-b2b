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
import { PedidoErpService } from './pedido-erp.service';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import {
  criarTabelaEnvios,
  fakeClientesErp,
  fakeEntrega,
  FakePedidoErp,
} from './testing/fake-pedido-erp';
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


/** Cliente → vendedor dono da carteira hoje. */
const CARTEIRA = new Map<number, number>([
  [10001, 501],
  [20002, 502],
  // Cliente mudou da carteira 501 para a 502; os pedidos antigos guardam CODVEND 501.
  [30003, 502],
]);

const item = (sequencia: number, codprod: number) => ({
  sequencia,
  codprod,
  descrprod: 'PECA FICTICIA TESTE',
  referencia: 'REF-001',
  qtdneg: 2,
  codvol: 'PC',
  codvol_padrao: 'PC',
  vlrunit: 125,
});

function semearPedidos(erp: FakePedidoErp, envios: ReturnType<typeof criarTabelaEnvios>) {
  const rascunho = (nunota: number, codparc: number, codvend: number, itens = 2) => {
    erp.semear(
      { nunota, codparc, codvend, nomeparc: `EMPRESA ${codparc}` },
      Array.from({ length: itens }, (_, i) => item(i + 1, 55001 + i)),
    );
    envios.semear({ uuid: `uuid-${nunota}`, nunota, revisao: 1, codparc, codvend });
  };
  rascunho(900001, 10001, 501);
  rascunho(900002, 20002, 502);
  rascunho(900003, 10001, 501);
  rascunho(900004, 30003, 501);
  // Confirmado pela empresa no ERP (STATUSNOTA L), sem ter sido "enviado" no B2B.
  rascunho(900005, 10001, 501);
  erp.confirmarNaEmpresa(900005);
  // Faturado (DTFATUR) mesmo com STATUSNOTA A e sem enviado_em.
  rascunho(900006, 10001, 501);
  erp.faturar(900006);
  // Pedido comum no ERP que não veio do B2B (sem order_submissions).
  erp.semear({ nunota: 900007, codparc: 10001, codvend: 501 }, [item(1, 55001)]);
  // Documento que não é pedido (TIPMOV V) do próprio CODPARC 10001.
  erp.semear({ nunota: 900008, codparc: 10001, codvend: 501 }, [item(1, 55001)], {
    tipmov: 'V',
  });
  // Já enviado pelo B2B (confirmar), ainda "a confirmar" no ERP.
  rascunho(900009, 10001, 501);
  envios.linhas.get('uuid-900009')!.enviado_em = new Date('2026-12-16T12:00:00Z');
  // Rascunho de um item só.
  rascunho(900010, 10001, 501, 1);
}

describe('B2B-23 — Autorização e proteção contra IDOR de escrita em /orders/:nunota', () => {
  let app: INestApplication;
  const erp = new FakePedidoErp();
  const envios = criarTabelaEnvios();
  const clientesErp = fakeClientesErp({ erp, carteira: CARTEIRA });
  let fotoErp = '';
  let fotoEnvios = '';

  // Com a API Gateway em uso, a posse sai do ClientesErpService: o caminho
  // antigo (SQL pelo SankhyaService) não pode ser usado.
  const sankhya = {
    usuario: 'INTEGRACAO_TESTE',
    query: jest.fn(async () => []),
    queryFirst: jest.fn(async () => null),
  };

  const usuariosPorId = new Map<bigint, UsuarioMock>(
    Object.values(USUARIOS).map((u) => [u.id, u]),
  );
  const usuariosPorToken = new Map<string, UsuarioMock>(
    Object.values(USUARIOS).map((u) => [u.token, u]),
  );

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
    order_submissions: envios,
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
        AcessoService,
        { provide: PedidoErpService, useValue: erp },
        { provide: ClientesEntregaService, useValue: fakeEntrega() },
        { provide: ClientesErpService, useValue: clientesErp },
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

  const fotografar = () => ({
    erp: JSON.stringify([...erp.pedidos.entries()]),
    envios: JSON.stringify([...envios.linhas.values()], (_k, v) =>
      typeof v === 'bigint' ? String(v) : v,
    ),
  });

  beforeEach(() => {
    erp.reset();
    envios.reset();
    semearPedidos(erp, envios);
    ({ erp: fotoErp, envios: fotoEnvios } = fotografar());
    clientesErp.chamadas.pedido.length = 0;
    clientesErp.chamadas.daCarteira.length = 0;
    sankhya.query.mockClear();
    sankhya.queryFirst.mockClear();
  });

  const auth = (token: string) => ({
    'X-API-KEY': API_KEY,
    Authorization: `Bearer ${token}`,
  });

  /** Nada gravado no ERP nem em order_submissions, e a posse veio da API Gateway. */
  const esperarNenhumaEscrita = () => {
    expect(erp.escritas).toBe(0);
    const agora = fotografar();
    expect(agora.erp).toBe(fotoErp);
    expect(agora.envios).toBe(fotoEnvios);
    expect(sankhya.query).not.toHaveBeenCalled();
    expect(sankhya.queryFirst).not.toHaveBeenCalled();
  };

  describe('Cross-tenant (cliente A tentando operar em pedido do cliente B)', () => {
    it('DELETE /orders/:nunota de outro codparc devolve 403 neutro e mantém pedido intacto', async () => {
      const res = await request(app.getHttpServer())
        .delete('/orders/900002')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);

      expect(res.body.error).toBe('Acesso negado.');
      esperarNenhumaEscrita();
      expect(clientesErp.chamadas.pedido).toEqual([900002]);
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

    it('POST /orders/:nunota/confirmar de outro codparc devolve 403 neutro e não marca enviado', async () => {
      const res = await request(app.getHttpServer())
        .post('/orders/900002/confirmar')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);

      expect(res.body.error).toBe('Acesso negado.');
      esperarNenhumaEscrita();
      expect(envios.porNunota(900002)!.enviado_em).toBeNull();
    });

    it('GET /orders/:nunota, POST e GET /orders/:nunota/pix de outro codparc devolvem o mesmo 403 neutro', async () => {
      const getRes = await request(app.getHttpServer())
        .get('/orders/900002')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);
      const pixRes = await request(app.getHttpServer())
        .post('/orders/900002/pix')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);
      const pixGet = await request(app.getHttpServer())
        .get('/orders/900002/pix')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);

      expect(getRes.body.error).toBe('Acesso negado.');
      expect(pixRes.body.error).toBe('Acesso negado.');
      expect(pixGet.body.error).toBe('Acesso negado.');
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
      const resGetNota = await request(app.getHttpServer())
        .get('/orders/900008')
        .set(auth(USUARIOS.empresaA.token))
        .expect(403);

      expect(resInexistente.body.error).toBe('Acesso negado.');
      expect(resNotaFiscal.body.error).toBe('Acesso negado.');
      expect(resGetNota.body.error).toBe('Acesso negado.');
      expect(clientesErp.chamadas.pedido).toEqual([999999, 900008, 900008]);
      esperarNenhumaEscrita();
    });

    it('POST /orders com uuid vazado de outro cliente devolve 403 e não altera o pedido alheio', async () => {
      const uuidAlheio = randomUUID();
      envios.semear({ uuid: uuidAlheio, nunota: 900002, revisao: 1, codparc: 20002 });
      ({ envios: fotoEnvios } = fotografar());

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
      expect(erp.chamadas.precos).toHaveLength(0);
      expect(erp.chamadas.simular).toHaveLength(0);
    });
  });

  describe('Próprio rascunho da conta de cliente (fluxo legítimo preservado)', () => {
    it('DELETE /orders/:nunota do próprio rascunho devolve 409: quem cancela é a empresa, no ERP', async () => {
      const res = await request(app.getHttpServer())
        .delete('/orders/900001')
        .set(auth(USUARIOS.empresaA.token))
        .expect(409);

      expect(res.body.error).toContain('Peça o cancelamento');
      esperarNenhumaEscrita();
      expect(erp.pedidos.has(900001)).toBe(true);
      expect(envios.porNunota(900001)).toBeDefined();
    });

    it('PATCH /orders/:nunota/itens no próprio rascunho regrava o pedido inteiro pelo PUT (erp.alterar)', async () => {
      const res = await request(app.getHttpServer())
        .patch('/orders/900001/itens')
        .set(auth(USUARIOS.empresaA.token))
        .send({ sequencia: 1, quantidade: 4 })
        .expect(200);

      expect(res.body.status).toBe('success');
      expect(erp.chamadas.incluir).toHaveLength(0);
      expect(erp.chamadas.alterar).toHaveLength(1);
      const { nunota, corpo } = erp.chamadas.alterar[0];
      expect(nunota).toBe(900001);
      // PUT substitui tudo: vão os dois itens, com local e preço já gravados.
      expect(corpo.itens).toEqual([
        expect.objectContaining({ codprod: 55001, quantidade: 4, valor_unitario: 125, codlocal: 101 }),
        expect.objectContaining({ codprod: 55002, quantidade: 2, valor_unitario: 125, codlocal: 101 }),
      ]);
      expect(res.body.data.itens[0]).toMatchObject({ sequencia: 1, quantidade: 4 });
    });

    it('PATCH de sequência inexistente devolve 404 sem gravar', async () => {
      await request(app.getHttpServer())
        .patch('/orders/900001/itens')
        .set(auth(USUARIOS.empresaA.token))
        .send({ sequencia: 9, quantidade: 4 })
        .expect(404);
      esperarNenhumaEscrita();
    });

    it('DELETE /orders/:nunota/itens/:seq no próprio rascunho regrava sem o item', async () => {
      const res = await request(app.getHttpServer())
        .delete('/orders/900001/itens/1')
        .set(auth(USUARIOS.empresaA.token))
        .expect(200);

      expect(res.body.status).toBe('success');
      expect(erp.chamadas.alterar).toHaveLength(1);
      expect(erp.chamadas.alterar[0].nunota).toBe(900001);
      expect(erp.chamadas.alterar[0].corpo.itens).toEqual([
        expect.objectContaining({ codprod: 55002 }),
      ]);
      expect(res.body.data.itens).toHaveLength(1);
    });

    it('DELETE do último item do rascunho devolve 400 sem gravar', async () => {
      const res = await request(app.getHttpServer())
        .delete('/orders/900010/itens/1')
        .set(auth(USUARIOS.empresaA.token))
        .expect(400);

      expect(res.body.error).toContain('ficaria sem itens');
      esperarNenhumaEscrita();
    });

    it('POST /orders/:nunota/confirmar no próprio rascunho devolve 200, não chama o ERP e marca enviado_em', async () => {
      const res = await request(app.getHttpServer())
        .post('/orders/900001/confirmar')
        .set(auth(USUARIOS.empresaA.token))
        .expect(200);

      expect(res.body.status).toBe('success');
      expect(res.body.data).toMatchObject({ nunota: 900001, rascunho: false, pix: null });
      expect(erp.escritas).toBe(0);
      expect(fotografar().erp).toBe(fotoErp);
      expect(envios.porNunota(900001)!.enviado_em).toBeInstanceOf(Date);
    });

    it('Pix pelo ERP não existe mais: POST /pix 409 e GET /pix 404 no próprio pedido', async () => {
      const post = await request(app.getHttpServer())
        .post('/orders/900001/pix')
        .set(auth(USUARIOS.empresaA.token))
        .expect(409);
      expect(post.body.error).toContain('Mercado Pago');

      await request(app.getHttpServer())
        .get('/orders/900001/pix')
        .set(auth(USUARIOS.empresaA.token))
        .expect(404);
      esperarNenhumaEscrita();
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
      expect(clientesErp.chamadas.daCarteira).toContainEqual([20002, 501]);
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

      // Leitura histórica continua permitida para o vendedor que vendeu o pedido.
      const resGet = await request(app.getHttpServer())
        .get('/orders/900004')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(200);
      expect(resGet.body.data.nunota).toBe(900004);
    });

    it('vendedor opera nos endpoints de escrita para cliente da própria carteira (descartar segue 409)', async () => {
      await request(app.getHttpServer())
        .patch('/orders/900003/itens')
        .set(auth(USUARIOS.vendedorA.token))
        .send({ sequencia: 1, quantidade: 3 })
        .expect(200);

      await request(app.getHttpServer())
        .delete('/orders/900003/itens/1')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(200);

      expect(erp.chamadas.alterar.map((c) => c.nunota)).toEqual([900003, 900003]);

      await request(app.getHttpServer())
        .post('/orders/900003/confirmar')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(200);
      expect(envios.porNunota(900003)!.enviado_em).toBeInstanceOf(Date);

      await request(app.getHttpServer())
        .delete('/orders/900003')
        .set(auth(USUARIOS.vendedorA.token))
        .expect(409);

      expect(erp.pedidos.has(900003)).toBe(true);
      expect(erp.chamadas.incluir).toHaveLength(0);
    });
  });

  describe('Restrição ao pedido editável (enviado_em nulo, STATUSNOTA A e sem DTFATUR)', () => {
    it.each([
      ['confirmado pela empresa no ERP (STATUSNOTA L)', 900005],
      ['faturado (DTFATUR preenchida)', 900006],
      ['pedido do ERP que não veio do B2B (sem order_submissions)', 900007],
      ['já enviado pelo B2B (enviado_em preenchido)', 900009],
    ])('%s: recusa PATCH, DELETE item e confirmar com 400 e descartar com 409', async (_d, nunota) => {
      const chamadas = [
        () =>
          request(app.getHttpServer())
            .patch(`/orders/${nunota}/itens`)
            .send({ sequencia: 1, quantidade: 2 }),
        () => request(app.getHttpServer()).delete(`/orders/${nunota}/itens/1`),
        () => request(app.getHttpServer()).post(`/orders/${nunota}/confirmar`),
      ];
      for (const chamar of chamadas) {
        const res = await chamar().set(auth(USUARIOS.empresaA.token)).expect(400);
        expect(res.body.error).toContain('já foi enviado');
      }
      await request(app.getHttpServer())
        .delete(`/orders/${nunota}`)
        .set(auth(USUARIOS.empresaA.token))
        .expect(409);

      esperarNenhumaEscrita();

      const det = await request(app.getHttpServer())
        .get(`/orders/${nunota}`)
        .set(auth(USUARIOS.empresaA.token))
        .expect(200);
      expect(det.body.data.rascunho).toBe(false);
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
