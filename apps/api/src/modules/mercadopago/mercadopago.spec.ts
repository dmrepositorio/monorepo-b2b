import 'reflect-metadata';
import { createHmac } from 'node:crypto';
import {
  BadRequestException,
  INestApplication,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { AcessoService } from '../../common/auth/acesso.service';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaService } from '../sankhya/sankhya.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { SettingsService } from '../settings/settings.service';
import { MERCADOPAGO_CHAVES } from '../settings/settings.catalog';
import { OrderService } from '../order/order.service';
import {
  MercadoPagoController,
  MercadoPagoWebhookController,
} from './mercadopago.controller';
import { MercadoPagoService } from './mercadopago.service';
import { MercadoPagoClient } from './mercadopago.client';
import { PciCardDataGuard } from './pci-card-data.guard';
import {
  buildMercadoPagoManifest,
  verifyMercadoPagoSignature,
} from './mercadopago-signature.util';
import { PERMISSOES } from '../admin/permissions.catalog';

const API_KEY_TESTE = 'test-api-key-b2b-10';
const CNPJ_EMPRESA_A = '11222333000181';
const CNPJ_EMPRESA_B = '11444777000161';
const WEBHOOK_SECRET_MOCK = 'whsec-mock-para-teste-b2b-10';
const ACCESS_TOKEN_MOCK = 'APP_USR-mock-token-para-teste-b2b-10';
const PUBLIC_KEY_MOCK = 'APP_USR-mock-public-key-b2b-10';

function assinarWebhook(params: {
  dataId: string;
  requestId: string;
  ts: string;
  secret?: string;
}) {
  const manifest = buildMercadoPagoManifest({
    dataId: params.dataId,
    requestId: params.requestId,
    ts: params.ts,
  });
  const v1 = createHmac('sha256', params.secret ?? WEBHOOK_SECRET_MOCK)
    .update(manifest)
    .digest('hex');
  return `ts=${params.ts},v1=${v1}`;
}

describe('verifyMercadoPagoSignature (unit)', () => {
  it('aceita assinatura HMAC-SHA256 válida (inclusive com espaços e data.id maiúsculo)', () => {
    const xSignature = assinarWebhook({
      dataId: 'ABC123',
      requestId: 'req-001',
      ts: '1704908010',
    });

    expect(
      verifyMercadoPagoSignature({
        xSignature: xSignature.replace(',', ', '),
        xRequestId: 'req-001',
        dataId: 'ABC123',
        secret: WEBHOOK_SECRET_MOCK,
      }),
    ).toBe(true);
  });

  it('rejeita assinatura adulterada, segredo ausente, cabeçalho ausente ou malformado', () => {
    const valida = assinarWebhook({
      dataId: '999',
      requestId: 'req-002',
      ts: '1704908010',
    });

    expect(
      verifyMercadoPagoSignature({
        xSignature: valida,
        xRequestId: 'req-002',
        dataId: '999',
        secret: 'outro-segredo',
      }),
    ).toBe(false);

    expect(
      verifyMercadoPagoSignature({
        xSignature: valida,
        xRequestId: 'req-002',
        dataId: '999',
        secret: null,
      }),
    ).toBe(false);

    expect(
      verifyMercadoPagoSignature({
        xSignature: undefined,
        xRequestId: 'req-002',
        dataId: '999',
        secret: WEBHOOK_SECRET_MOCK,
      }),
    ).toBe(false);

    expect(
      verifyMercadoPagoSignature({
        xSignature: 'ts=abc,v1=deadbeef',
        xRequestId: 'req-002',
        dataId: '999',
        secret: WEBHOOK_SECRET_MOCK,
      }),
    ).toBe(false);
  });
});

describe('MercadoPagoModule — fluxos HTTP completos com mock (B2B-10)', () => {
  let app: INestApplication;
  let mpClient: { criarPagamento: jest.Mock; consultarPagamento: jest.Mock };
  let orderService: { confirmarPagamentoOnline: jest.Mock };
  let repo: {
    findPedidoByNunota: jest.Mock;
    findClienteOrcamento: jest.Mock;
  };
  let sankhya: { queryFirst: jest.Mock };

  // Banco em memória simulado para Prisma
  let settingsMap: Map<string, string>;
  let mpOrders: Map<number, any>;
  let mpPayments: Map<bigint, any>;
  let mpWebhookEvents: Map<string, any>;
  let nextPaymentId: bigint;
  let nextEventId: bigint;

  const tokensSessao: Record<string, { sid: string; userId: bigint; codvend: number | null }> = {
    'token-empresa-a': { sid: 'sid-emp-a', userId: BigInt(1), codvend: 5 },
    'token-empresa-b': { sid: 'sid-emp-b', userId: BigInt(2), codvend: 5 },
    'token-empresa-sem-cnpj': { sid: 'sid-sem-cnpj', userId: BigInt(3), codvend: 5 },
    'token-empresa-cpf': { sid: 'sid-cpf', userId: BigInt(4), codvend: 5 },
    'token-vendedor': { sid: 'sid-vend', userId: BigInt(5), codvend: 5 },
    'token-admin': { sid: 'sid-adm', userId: BigInt(6), codvend: null },
  };

  const usuariosDb: Record<string, any> = {
    '1': {
      id: BigInt(1),
      name: 'Auto Pecas Alfa LTDA',
      email: 'financeiro@alfa.com.br',
      documento: CNPJ_EMPRESA_A,
      role: 'empresa',
      released: true,
      permissions: [
        { permission: PERMISSOES.PEDIDOS_CRIAR },
        { permission: PERMISSOES.PEDIDOS_VER },
      ],
      user_integrations: [{ type: 'company', seller_code: 5, erp_sync_id: '1001' }],
    },
    '2': {
      id: BigInt(2),
      name: 'Auto Pecas Beta LTDA',
      email: 'financeiro@beta.com.br',
      documento: CNPJ_EMPRESA_B,
      role: 'empresa',
      released: true,
      permissions: [
        { permission: PERMISSOES.PEDIDOS_CRIAR },
        { permission: PERMISSOES.PEDIDOS_VER },
      ],
      user_integrations: [{ type: 'company', seller_code: 5, erp_sync_id: '2002' }],
    },
    '3': {
      id: BigInt(3),
      name: 'Empresa Sem CNPJ',
      email: 'sem@cnpj.com.br',
      documento: null,
      role: 'empresa',
      released: true,
      permissions: [
        { permission: PERMISSOES.PEDIDOS_CRIAR },
        { permission: PERMISSOES.PEDIDOS_VER },
      ],
      user_integrations: [{ type: 'company', seller_code: 5, erp_sync_id: '3003' }],
    },
    '4': {
      id: BigInt(4),
      name: 'Pessoa Fisica CPF',
      email: 'pf@teste.com.br',
      documento: '12345678909',
      role: 'empresa',
      released: true,
      permissions: [
        { permission: PERMISSOES.PEDIDOS_CRIAR },
        { permission: PERMISSOES.PEDIDOS_VER },
      ],
      user_integrations: [{ type: 'company', seller_code: 5, erp_sync_id: '4004' }],
    },
    '5': {
      id: BigInt(5),
      name: 'Vendedor Joao',
      email: 'joao@social.com.br',
      documento: null,
      role: 'vendedor',
      released: true,
      permissions: [
        { permission: PERMISSOES.PEDIDOS_CRIAR },
        { permission: PERMISSOES.PEDIDOS_VER },
      ],
      user_integrations: [{ type: 'vendor', seller_code: 5, erp_sync_id: '55' }],
    },
    '6': {
      id: BigInt(6),
      name: 'Admin Sistema',
      email: 'admin@social.com.br',
      documento: null,
      role: 'admin',
      released: true,
      permissions: [],
      user_integrations: [],
    },
  };

  const pedidosErp = new Map<number, any>();
  const clientesErp = new Map<number, any>();

  const envBackup = { ...process.env };

  beforeEach(async () => {
    process.env.API_KEY = API_KEY_TESTE;
    // Sem nenhuma env var de Mercado Pago: tudo vem do admin (tabela settings)!
    delete process.env.MERCADOPAGO_ACCESS_TOKEN;
    delete process.env.MERCADOPAGO_PUBLIC_KEY;
    delete process.env.MERCADOPAGO_WEBHOOK_SECRET;
    delete process.env.MERCADOPAGO_CODTIPVENDA_CARTAO;
    delete process.env.MERCADOPAGO_CODTIPVENDA_PIX;
    delete process.env.MERCADOPAGO_CODTIPVENDA_BOLETO;
    delete process.env.MERCADOPAGO_WEBHOOK_URL;

    settingsMap = new Map<string, string>([
      [MERCADOPAGO_CHAVES.access_token, ACCESS_TOKEN_MOCK],
      [MERCADOPAGO_CHAVES.public_key, PUBLIC_KEY_MOCK],
      [MERCADOPAGO_CHAVES.webhook_secret, WEBHOOK_SECRET_MOCK],
      [MERCADOPAGO_CHAVES.codtipvenda_cartao, '501'],
      [MERCADOPAGO_CHAVES.codtipvenda_pix, '502'],
      [MERCADOPAGO_CHAVES.codtipvenda_boleto, '503'],
    ]);

    mpOrders = new Map();
    mpPayments = new Map();
    mpWebhookEvents = new Map();
    nextPaymentId = BigInt(1);
    nextEventId = BigInt(1);

    pedidosErp.clear();
    pedidosErp.set(3369100, {
      nunota: 3369100,
      codparc: 1001,
      codvend: 5,
      vlrnota: 459.9,
      ad_offline: 'S',
      statusnota: 'A',
      codtipoper: 1000,
      codtipvenda: 502,
    });
    pedidosErp.set(3369200, {
      nunota: 3369200,
      codparc: 2002,
      codvend: 5,
      vlrnota: 999.0,
      ad_offline: 'S',
      statusnota: 'A',
      codtipoper: 1000,
      codtipvenda: 502,
    });

    clientesErp.clear();
    clientesErp.set(1001, {
      codparc: 1001,
      razaosocial: 'AUTO PECAS ALFA LTDA',
      nomeparc: 'AUTO PECAS ALFA',
      cgc_cpf: CNPJ_EMPRESA_A,
      email: 'financeiro@alfa.com.br',
      emailnfe: 'nfe@alfa.com.br',
      tipo_logradouro: 'AV',
      logradouro: 'GOIAS',
      numend: '1500',
      bairro: 'CENTRO',
      cidade: 'GOIANIA',
      uf: 'GO',
      cep: '74005010',
    });

    const prismaMock = {
      users: {
        findUnique: jest.fn(async ({ where }: any) => usuariosDb[String(where.id)] ?? null),
      },
      settings: {
        findMany: jest.fn(async (args?: any) => {
          const filtro = args?.where?.chave?.in as string[] | undefined;
          const all = [...settingsMap.entries()].map(([chave, valor]) => ({
            chave,
            valor,
            object_key: null,
            mime: null,
            updated_at: new Date(),
          }));
          return filtro ? all.filter((l) => filtro.includes(l.chave)) : all;
        }),
      },
      mercadopago_orders: {
        findUnique: jest.fn(async ({ where }: any) => mpOrders.get(where.nunota) ?? null),
        upsert: jest.fn(async ({ where, create, update }: any) => {
          const atual = mpOrders.get(where.nunota);
          const salvo = atual
            ? { ...atual, ...update }
            : {
                ...create,
                mp_payment_id_aprovado: null,
                confirmado_erp_em: null,
                ultimo_erro_erp: null,
                created_at: new Date(),
                updated_at: new Date(),
              };
          mpOrders.set(where.nunota, salvo);
          return salvo;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const atual = mpOrders.get(where.nunota);
          if (!atual) return { count: 0 };
          if (where.confirmado_erp_em === null && atual.confirmado_erp_em !== null) {
            return { count: 0 };
          }
          if (where.status?.notIn && where.status.notIn.includes(atual.status)) {
            return { count: 0 };
          }
          mpOrders.set(where.nunota, { ...atual, ...data });
          return { count: 1 };
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const atual = mpOrders.get(where.nunota);
          const novo = { ...atual, ...data };
          mpOrders.set(where.nunota, novo);
          return novo;
        }),
      },
      mercadopago_payments: {
        create: jest.fn(async ({ data }: any) => {
          const id = nextPaymentId++;
          const row = {
            id,
            mp_payment_id: null,
            status_detail: null,
            pix_qr_code: null,
            pix_qr_code_base64: null,
            boleto_url: null,
            boleto_linha_digitavel: null,
            expira_em: null,
            aprovado_em: null,
            ultimo_payload_seguro: null,
            created_at: new Date(),
            updated_at: new Date(),
            ...data,
          };
          mpPayments.set(id, row);
          return row;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const atual = mpPayments.get(where.id);
          const novo = { ...atual, ...data };
          mpPayments.set(where.id, novo);
          return novo;
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id !== undefined) return mpPayments.get(where.id) ?? null;
          if (where.mp_payment_id !== undefined) {
            return (
              [...mpPayments.values()].find(
                (p) => p.mp_payment_id === where.mp_payment_id,
              ) ?? null
            );
          }
          return null;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          [...mpPayments.values()]
            .filter((p) => p.nunota === where.nunota)
            .sort((a, b) => Number(b.id - a.id)),
        ),
      },
      mercadopago_webhook_events: {
        create: jest.fn(async ({ data }: any) => {
          if (mpWebhookEvents.has(data.event_key)) {
            throw new Error('Unique constraint failed on event_key');
          }
          const row = {
            id: nextEventId++,
            processado: false,
            resultado: null,
            erro: null,
            received_at: new Date(),
            processed_at: null,
            ...data,
          };
          mpWebhookEvents.set(data.event_key, row);
          return row;
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          return mpWebhookEvents.get(where.event_key) ?? null;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          for (const [k, v] of mpWebhookEvents.entries()) {
            if (v.id === where.id) {
              const novo = { ...v, ...data };
              mpWebhookEvents.set(k, novo);
              return novo;
            }
          }
          return null;
        }),
      },
    };

    const tokenServiceMock = {
      renovar: jest.fn(async (token: string) => tokensSessao[token] ?? null),
    };

    sankhya = {
      queryFirst: jest.fn(async (sql: string) => {
        const match = sql.match(/where c\.nunota = (\d+)/i);
        if (!match) return null;
        const p = pedidosErp.get(Number(match[1]));
        if (!p) return null;
        return { codvend: p.codvend, codparc: p.codparc, da_carteira: 1 };
      }),
    };

    repo = {
      findPedidoByNunota: jest.fn(async (nunota: number) => pedidosErp.get(nunota) ?? null),
      findClienteOrcamento: jest.fn(async (codparc: number) => clientesErp.get(codparc) ?? null),
    };

    orderService = {
      confirmarPagamentoOnline: jest.fn(async (nunota: number) => {
        const p = pedidosErp.get(nunota);
        if (p) p.ad_offline = null;
        return { nunota, ja_confirmado: false, pedido: p };
      }),
    };

    mpClient = {
      criarPagamento: jest.fn(),
      consultarPagamento: jest.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [MercadoPagoController, MercadoPagoWebhookController],
      providers: [
        MercadoPagoService,
        SettingsService,
        AcessoService,
        PciCardDataGuard,
        { provide: PrismaService, useValue: prismaMock },
        { provide: TokenService, useValue: tokenServiceMock },
        { provide: SankhyaService, useValue: sankhya },
        { provide: SankhyaRepository, useValue: repo },
        { provide: OrderService, useValue: orderService },
        { provide: MercadoPagoClient, useValue: mpClient },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
        // Dependências auxiliares de SettingsService (não usadas nos testes de MP)
        { provide: 'StorageService', useValue: {} },
      ],
    })
      .overrideProvider(SettingsService)
      .useFactory({
        factory: () =>
          new SettingsService(prismaMock as any, {} as any, {
            findAtivasPorCodigo: jest.fn(async () => new Map()),
          } as any),
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
        exceptionFactory: (errs) => {
          const formatted: Record<string, string[]> = {};
          for (const err of errs) {
            formatted[err.property] = err.constraints
              ? Object.values(err.constraints)
              : ['Parâmetro inválido.'];
          }
          return new BadRequestException(formatted);
        },
      }),
    );
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  afterAll(() => {
    process.env = envBackup;
  });

  describe('D3 — Autenticação e autorização (401 / 403)', () => {
    it('rejeita anônimo sem sessão com 401 em config e criação de pagamento', async () => {
      await request(app.getHttpServer())
        .get('/api/payments/mercadopago/config')
        .set('X-API-KEY', API_KEY_TESTE)
        .expect(401);

      await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .send({ nunota: 3369100, metodo: 'pix' })
        .expect(401);
    });

    it('rejeita vendedor, admin, empresa sem CNPJ e conta com CPF com 403', async () => {
      for (const token of [
        'token-vendedor',
        'token-admin',
        'token-empresa-sem-cnpj',
        'token-empresa-cpf',
      ]) {
        await request(app.getHttpServer())
          .get('/api/payments/mercadopago/config')
          .set('X-API-KEY', API_KEY_TESTE)
          .set('Authorization', `Bearer ${token}`)
          .expect(403);

        await request(app.getHttpServer())
          .post('/api/payments/mercadopago')
          .set('X-API-KEY', API_KEY_TESTE)
          .set('Authorization', `Bearer ${token}`)
          .send({ nunota: 3369100, metodo: 'pix' })
          .expect(403);
      }

      expect(mpClient.criarPagamento).not.toHaveBeenCalled();
    });

    it('permite empresa com CNPJ consultar config sem vazar segredos', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/payments/mercadopago/config')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .expect(200);

      expect(res.body.data).toEqual({
        public_key: PUBLIC_KEY_MOCK,
        meios: { cartao: true, pix: true, boleto: true },
      });
      expect(JSON.stringify(res.body)).not.toContain(ACCESS_TOKEN_MOCK);
      expect(JSON.stringify(res.body)).not.toContain(WEBHOOK_SECRET_MOCK);
    });
  });

  describe('D2 — Posse e valor do ERP', () => {
    it('retorna 403 se a empresa tentar pagar pedido de outra empresa', async () => {
      await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369200, metodo: 'pix' })
        .expect(403);

      expect(mpClient.criarPagamento).not.toHaveBeenCalled();
    });

    it('rejeita tentativa de enviar valor/amount pelo cliente (forbidNonWhitelisted)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix', valor: 0.01 });

      expect(res.status).toBe(412);
      expect(mpClient.criarPagamento).not.toHaveBeenCalled();
    });
  });

  describe('D5 — Meio indisponível sem CODTIPVENDA / credenciais', () => {
    it('retorna false no config e 409 "meio de pagamento indisponível" ao tentar pagar', async () => {
      settingsMap.delete(MERCADOPAGO_CHAVES.codtipvenda_boleto);

      const cfg = await request(app.getHttpServer())
        .get('/api/payments/mercadopago/config')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .expect(200);

      expect(cfg.body.data.meios).toEqual({
        cartao: true,
        pix: true,
        boleto: false,
      });

      const res = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'boleto' })
        .expect(409);

      expect(res.body.error).toBe('meio de pagamento indisponível');
      expect(mpClient.criarPagamento).not.toHaveBeenCalled();
    });
  });

  describe('D6 — Cartão tokenizado e bloqueio PCI de dados brutos', () => {
    it('recusa com HTTP 400 e sem logar qualquer campo de número de cartão, CVV ou validade', async () => {
      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const errSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const debugSpy = jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);

      const casosProibidos = [
        { card_number: '4111111111111111' },
        { cardNumber: '4111111111111111' },
        { pan: '4111111111111111' },
        { numero_cartao: '4111111111111111' },
        { cvv: '123' },
        { cvc: '123' },
        { security_code: '123' },
        { expiration_month: '12' },
        { expiration_year: '2029' },
        { validade: '12/29' },
        { card: { number: '4111111111111111' } },
      ];

      for (const extra of casosProibidos) {
        const res = await request(app.getHttpServer())
          .post('/api/payments/mercadopago')
          .set('X-API-KEY', API_KEY_TESTE)
          .set('Authorization', 'Bearer token-empresa-a')
          .send({
            nunota: 3369100,
            metodo: 'cartao',
            token: 'tok-abc',
            payment_method_id: 'visa',
            installments: 3,
            ...extra,
          });

        expect(res.status).toBe(400);
        expect(JSON.stringify(res.body)).not.toContain('4111111111111111');
      }

      const todosLogs = [
        ...logSpy.mock.calls,
        ...warnSpy.mock.calls,
        ...errSpy.mock.calls,
        ...debugSpy.mock.calls,
      ].join(' ');
      expect(todosLogs).not.toContain('4111111111111111');
      expect(todosLogs).not.toContain('card_number');
      expect(todosLogs).not.toContain('cvv');
      expect(mpClient.criarPagamento).not.toHaveBeenCalled();
    });

    it('D1: cartão aprovado na hora confirma o pedido no ERP imediatamente usando valor do ERP', async () => {
      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 900001,
        status: 'approved',
        status_detail: 'accredited',
        payment_method_id: 'visa',
        issuer_id: '24',
        installments: 3,
        transaction_amount: 459.9,
        date_approved: '2026-12-02T19:00:00.000Z',
      });

      const res = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({
          nunota: 3369100,
          metodo: 'cartao',
          token: 'tok-mp-valido-123',
          payment_method_id: 'visa',
          issuer_id: '24',
          installments: 3,
        })
        .expect(200);

      expect(mpClient.criarPagamento).toHaveBeenCalledWith(
        expect.objectContaining({
          accessToken: ACCESS_TOKEN_MOCK,
          idempotencyKey: expect.any(String),
          payload: expect.objectContaining({
            transaction_amount: 459.9,
            external_reference: '3369100',
            token: 'tok-mp-valido-123',
            payment_method_id: 'visa',
            issuer_id: '24',
            installments: 3,
            payer: expect.objectContaining({
              email: 'financeiro@alfa.com.br',
              identification: { type: 'CNPJ', number: CNPJ_EMPRESA_A },
            }),
          }),
        }),
      );
      // Nunca envia date_of_expiration (D7).
      expect(mpClient.criarPagamento.mock.calls[0][0].payload).not.toHaveProperty(
        'date_of_expiration',
      );
      expect(orderService.confirmarPagamentoOnline).toHaveBeenCalledTimes(1);
      expect(orderService.confirmarPagamentoOnline).toHaveBeenCalledWith(3369100);
      expect(res.body.data.status).toBe('approved');
      expect(res.body.data.pedido_confirmado).toBe(true);
    });

    it('D1: cartão recusado não confirma pedido e permite nova tentativa no MESMO pedido com novo X-Idempotency-Key', async () => {
      mpClient.criarPagamento
        .mockResolvedValueOnce({
          id: 900002,
          status: 'rejected',
          status_detail: 'cc_rejected_insufficient_amount',
          payment_method_id: 'master',
          installments: 1,
        })
        .mockResolvedValueOnce({
          id: 900003,
          status: 'approved',
          status_detail: 'accredited',
          payment_method_id: 'visa',
          installments: 1,
          date_approved: '2026-12-02T19:05:00.000Z',
        });

      const r1 = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({
          nunota: 3369100,
          metodo: 'cartao',
          token: 'tok-recusado',
          payment_method_id: 'master',
          installments: 1,
        })
        .expect(200);

      expect(r1.body.data.status).toBe('rejected');
      expect(r1.body.data.pedido_confirmado).toBe(false);
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();

      // Segunda tentativa no MESMO pedido 3369100
      const r2 = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({
          nunota: 3369100,
          metodo: 'cartao',
          token: 'tok-aprovado',
          payment_method_id: 'visa',
          installments: 1,
        })
        .expect(200);

      expect(r2.body.data.status).toBe('approved');
      expect(r2.body.data.pedido_confirmado).toBe(true);
      expect(orderService.confirmarPagamentoOnline).toHaveBeenCalledTimes(1);

      const key1 = mpClient.criarPagamento.mock.calls[0][0].idempotencyKey;
      const key2 = mpClient.criarPagamento.mock.calls[1][0].idempotencyKey;
      expect(key1).toBeTruthy();
      expect(key2).toBeTruthy();
      expect(key1).not.toBe(key2);
    });
  });

  describe('D7 — Pix, Boleto e validação prévia do pagador', () => {
    it('Pix retorna qr_code, qr_code_base64 e expira_em sem enviar date_of_expiration e sem confirmar no ERP', async () => {
      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 910001,
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
        payment_method_id: 'pix',
        date_of_expiration: '2026-12-03T19:00:00.000Z',
        point_of_interaction: {
          transaction_data: {
            qr_code: '00020126580014br.gov.bcb.pix...',
            qr_code_base64: 'iVBORw0KGgoAAAANSUhEUg==',
          },
        },
      });

      const res = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix' })
        .expect(200);

      expect(mpClient.criarPagamento.mock.calls[0][0].payload).not.toHaveProperty(
        'date_of_expiration',
      );
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();
      expect(res.body.data.pedido_confirmado).toBe(false);
      expect(res.body.data.pix).toEqual({
        qr_code: '00020126580014br.gov.bcb.pix...',
        qr_code_base64: 'iVBORw0KGgoAAAANSUhEUg==',
        expira_em: '2026-12-03T19:00:00.000Z',
      });
      expect(res.body.data.boleto).toBeNull();
    });

    it('Boleto retorna url, linha_digitavel e expira_em sem enviar date_of_expiration e sem confirmar no ERP', async () => {
      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 920001,
        status: 'pending',
        status_detail: 'pending_waiting_payment',
        payment_method_id: 'bolbradesco',
        date_of_expiration: '2026-12-05T23:59:59.000Z',
        transaction_details: {
          external_resource_url: 'https://www.mercadopago.com.br/payments/920001/ticket',
        },
        barcode: {
          content: '23793381286008301352856000063307789840000045990',
        },
      });

      const res = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'boleto' })
        .expect(200);

      const payloadEnviado = mpClient.criarPagamento.mock.calls[0][0].payload;
      expect(payloadEnviado).not.toHaveProperty('date_of_expiration');
      expect(payloadEnviado.payer.address).toEqual({
        zip_code: '74005010',
        street_name: 'AV GOIAS',
        street_number: '1500',
        neighborhood: 'CENTRO',
        city: 'GOIANIA',
        federal_unit: 'GO',
      });
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();
      expect(res.body.data.boleto).toEqual({
        url: 'https://www.mercadopago.com.br/payments/920001/ticket',
        linha_digitavel: '23793381286008301352856000063307789840000045990',
        expira_em: '2026-12-05T23:59:59.000Z',
      });
    });

    it('recusa com 400 e NÃO chama o Mercado Pago quando falta endereço obrigatório para boleto', async () => {
      clientesErp.set(1001, {
        ...clientesErp.get(1001),
        cep: null,
        uf: null,
      });

      const res = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'boleto' })
        .expect(400);

      expect(res.body.error).toContain('CEP');
      expect(res.body.error).toContain('UF');
      expect(mpClient.criarPagamento).not.toHaveBeenCalled();
    });
  });

  describe('Webhook público, assinatura, consulta direta no MP, idempotência e D8', () => {
    it('funciona sem X-API-KEY e sem sessão, rejeitando assinatura inválida/ausente com 401', async () => {
      // Sem assinatura -> 401
      await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago')
        .send({ id: 'evt-1', type: 'payment', action: 'payment.updated', data: { id: '910001' } })
        .expect(401);

      // Assinatura adulterada -> 401
      await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago')
        .set('x-request-id', 'req-bad')
        .set('x-signature', 'ts=1704908010,v1=' + '0'.repeat(64))
        .send({ id: 'evt-1', type: 'payment', action: 'payment.updated', data: { id: '910001' } })
        .expect(401);

      expect(mpClient.consultarPagamento).not.toHaveBeenCalled();
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();
    });

    it('D1: nunca confia no corpo do webhook; consulta GET /v1/payments/{id} antes de confirmar e garante idempotência', async () => {
      // 1) Cria cobrança Pix (fica pendente em rascunho)
      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 910055,
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
        payment_method_id: 'pix',
        point_of_interaction: {
          transaction_data: { qr_code: 'pix-code', qr_code_base64: 'base64' },
        },
      });

      await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix' })
        .expect(200);

      // 2) Webhook forjado diz "approved" no body, mas GET /v1/payments/910055 retorna "pending" -> NÃO confirma!
      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 910055,
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
      });

      const sig1 = assinarWebhook({ dataId: '910055', requestId: 'req-spoof', ts: '1704908100' });
      await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=910055&type=payment')
        .set('x-request-id', 'req-spoof')
        .set('x-signature', sig1)
        .send({
          id: 'notif-1',
          type: 'payment',
          action: 'payment.updated',
          status: 'approved', // mentira no corpo!
          data: { id: '910055' },
          campo_extra_mp: 'tolerado',
        })
        .expect(200);

      expect(mpClient.consultarPagamento).toHaveBeenCalledTimes(1);
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();

      // 3) Webhook real: GET /v1/payments/910055 retorna "approved" -> confirma 1 vez no ERP!
      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 910055,
        status: 'approved',
        status_detail: 'accredited',
        date_approved: '2026-12-02T19:10:00.000Z',
      });

      const sig2 = assinarWebhook({ dataId: '910055', requestId: 'req-ok-1', ts: '1704908200' });
      const resOk = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=910055&type=payment')
        .set('x-request-id', 'req-ok-1')
        .set('x-signature', sig2)
        .send({
          id: 'notif-2',
          type: 'payment',
          action: 'payment.updated',
          data: { id: '910055' },
        })
        .expect(200);

      expect(resOk.body.data).toMatchObject({
        recebido: true,
        duplicado: false,
        status: 'approved',
        resultado: 'confirmado_erp',
      });
      expect(orderService.confirmarPagamentoOnline).toHaveBeenCalledTimes(1);

      // 4) Reentrega idêntica do MESMO evento -> idempotente (não chama MP nem ERP de novo)!
      const resDup = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=910055&type=payment')
        .set('x-request-id', 'req-ok-1')
        .set('x-signature', sig2)
        .send({
          id: 'notif-2',
          type: 'payment',
          action: 'payment.updated',
          data: { id: '910055' },
        })
        .expect(200);

      expect(resDup.body.data).toEqual({ recebido: true, duplicado: true });
      expect(mpClient.consultarPagamento).toHaveBeenCalledTimes(2);
      expect(orderService.confirmarPagamentoOnline).toHaveBeenCalledTimes(1);

      // 5) Outro evento (id diferente) também com approved -> lock atômico impede confirmar 2x!
      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 910055,
        status: 'approved',
        status_detail: 'accredited',
      });
      const sig3 = assinarWebhook({ dataId: '910055', requestId: 'req-ok-2', ts: '1704908300' });
      const resSecondEvt = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=910055&type=payment')
        .set('x-request-id', 'req-ok-2')
        .set('x-signature', sig3)
        .send({
          id: 'notif-3',
          type: 'payment',
          action: 'payment.updated',
          data: { id: '910055' },
        })
        .expect(200);

      expect(resSecondEvt.body.data.resultado).toBe('ja_confirmado');
      expect(orderService.confirmarPagamentoOnline).toHaveBeenCalledTimes(1);
    });

    it('D8: webhook de estorno (refunded) atualiza status local e registra log sem acionar o ERP', async () => {
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

      // Cria e aprova no cartão
      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 930001,
        status: 'approved',
        status_detail: 'accredited',
        payment_method_id: 'visa',
        installments: 1,
        date_approved: '2026-12-02T19:00:00.000Z',
      });

      await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({
          nunota: 3369100,
          metodo: 'cartao',
          token: 'tok-ok',
          payment_method_id: 'visa',
          installments: 1,
        })
        .expect(200);

      orderService.confirmarPagamentoOnline.mockClear();

      // Chega webhook de estorno
      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 930001,
        status: 'refunded',
        status_detail: 'refunded',
      });

      const sig = assinarWebhook({ dataId: '930001', requestId: 'req-refund', ts: '1704909000' });
      const res = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=930001&type=payment')
        .set('x-request-id', 'req-refund')
        .set('x-signature', sig)
        .send({
          id: 'notif-refund',
          type: 'payment',
          action: 'payment.updated',
          data: { id: '930001' },
        })
        .expect(200);

      expect(res.body.data).toMatchObject({
        recebido: true,
        status: 'refunded',
        resultado: 'status_atualizado',
      });
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();
      expect(mpOrders.get(3369100).status).toBe('estornado');
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('refunded'));
    });

    it('rejeita webhook com 401 quando webhook_secret não está configurado no painel nem no env', async () => {
      settingsMap.delete(MERCADOPAGO_CHAVES.webhook_secret);

      const sig = assinarWebhook({ dataId: '910001', requestId: 'req-nosecret', ts: '1704909100' });
      await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=910001&type=payment')
        .set('x-request-id', 'req-nosecret')
        .set('x-signature', sig)
        .send({ id: 'notif-ns', type: 'payment', data: { id: '910001' } })
        .expect(401);

      expect(mpClient.consultarPagamento).not.toHaveBeenCalled();
    });
  });
});
