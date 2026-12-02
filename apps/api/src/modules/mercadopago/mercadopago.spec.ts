import 'reflect-metadata';
import { createHmac } from 'node:crypto';
import {
  BadRequestException,
  INestApplication,
  Logger,
  ServiceUnavailableException,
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
import { MercadoPagoService, PRAZO_CREATING_MS } from './mercadopago.service';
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
const CNPJ_EMPRESA_TESTE = '22740455000186';

const WEBHOOK_SECRET_MOCK = 'whsec-mock-para-teste-b2b-10';
const ACCESS_TOKEN_MOCK = 'APP_USR-mock-token-para-teste-b2b-10';
const PUBLIC_KEY_MOCK = 'APP_USR-mock-public-key-b2b-10';

const TESTE_WEBHOOK_SECRET_MOCK = 'whsec-sandbox-teste-secreto-9999';
const TESTE_ACCESS_TOKEN_MOCK = 'TEST-sandbox-access-token-secreto-8888';
const TESTE_PUBLIC_KEY_MOCK = 'TEST-sandbox-public-key-7777';

function tsAtualSegundos(offsetSegundos = 0): string {
  return String(Math.floor(Date.now() / 1000) + offsetSegundos);
}

function assinarWebhook(params: {
  dataId: string;
  requestId: string;
  ts?: string;
  secret?: string;
}) {
  const ts = params.ts ?? tsAtualSegundos();
  const manifest = buildMercadoPagoManifest({
    dataId: params.dataId,
    requestId: params.requestId,
    ts,
  });
  const v1 = createHmac('sha256', params.secret ?? WEBHOOK_SECRET_MOCK)
    .update(manifest)
    .digest('hex');
  return `ts=${ts},v1=${v1}`;
}

describe('verifyMercadoPagoSignature (unit + B1/F9 tolerância de 5 min)', () => {
  it('aceita assinatura HMAC-SHA256 válida dentro da janela de 5 min (segundos e milissegundos, com data.id maiúsculo)', () => {
    const agoraMs = 1_764_700_000_000;
    const tsSeg = String(Math.floor(agoraMs / 1000) - 60); // 1 min atrás
    const xSignatureSeg = assinarWebhook({
      dataId: 'ABC123',
      requestId: 'req-001',
      ts: tsSeg,
    });

    expect(
      verifyMercadoPagoSignature({
        xSignature: xSignatureSeg.replace(',', ', '),
        xRequestId: 'req-001',
        dataId: 'ABC123',
        secret: WEBHOOK_SECRET_MOCK,
        nowMs: agoraMs,
      }),
    ).toBe(true);

    // Timestamp em milissegundos (13 dígitos), também aceito dentro de 5 min
    const tsMs = String(agoraMs - 120_000);
    const xSignatureMs = assinarWebhook({
      dataId: '999888',
      requestId: 'req-001-ms',
      ts: tsMs,
    });
    expect(
      verifyMercadoPagoSignature({
        xSignature: xSignatureMs,
        xRequestId: 'req-001-ms',
        dataId: '999888',
        secret: WEBHOOK_SECRET_MOCK,
        nowMs: agoraMs,
      }),
    ).toBe(true);
  });

  it('B1/F9: rejeita assinatura com ts fora da janela de 5 minutos (passado e futuro)', () => {
    const agoraMs = 1_764_700_000_000;
    const tsAntigo = String(Math.floor(agoraMs / 1000) - 301); // 5min01s atrás
    const tsFuturo = String(Math.floor(agoraMs / 1000) + 301); // 5min01s à frente

    const sigAntiga = assinarWebhook({
      dataId: '999',
      requestId: 'req-old',
      ts: tsAntigo,
    });
    const sigFutura = assinarWebhook({
      dataId: '999',
      requestId: 'req-fut',
      ts: tsFuturo,
    });

    expect(
      verifyMercadoPagoSignature({
        xSignature: sigAntiga,
        xRequestId: 'req-old',
        dataId: '999',
        secret: WEBHOOK_SECRET_MOCK,
        nowMs: agoraMs,
      }),
    ).toBe(false);

    expect(
      verifyMercadoPagoSignature({
        xSignature: sigFutura,
        xRequestId: 'req-fut',
        dataId: '999',
        secret: WEBHOOK_SECRET_MOCK,
        nowMs: agoraMs,
      }),
    ).toBe(false);
  });

  it('rejeita assinatura adulterada, segredo ausente, cabeçalho ausente ou malformado', () => {
    const agoraMs = 1_764_700_000_000;
    const ts = String(Math.floor(agoraMs / 1000));
    const valida = assinarWebhook({
      dataId: '999',
      requestId: 'req-002',
      ts,
    });

    expect(
      verifyMercadoPagoSignature({
        xSignature: valida,
        xRequestId: 'req-002',
        dataId: '999',
        secret: 'outro-segredo',
        nowMs: agoraMs,
      }),
    ).toBe(false);

    expect(
      verifyMercadoPagoSignature({
        xSignature: valida,
        xRequestId: 'req-002',
        dataId: '999',
        secret: null,
        nowMs: agoraMs,
      }),
    ).toBe(false);

    expect(
      verifyMercadoPagoSignature({
        xSignature: undefined,
        xRequestId: 'req-002',
        dataId: '999',
        secret: WEBHOOK_SECRET_MOCK,
        nowMs: agoraMs,
      }),
    ).toBe(false);

    expect(
      verifyMercadoPagoSignature({
        xSignature: 'ts=abc,v1=deadbeef',
        xRequestId: 'req-002',
        dataId: '999',
        secret: WEBHOOK_SECRET_MOCK,
        nowMs: agoraMs,
      }),
    ).toBe(false);
  });
});

describe('MercadoPagoModule — fluxos HTTP completos com mock (B2B-10 — Rodada 3)', () => {
  let app: INestApplication;
  let settingsService: SettingsService;
  let mpClient: {
    criarPagamento: jest.Mock;
    consultarPagamento: jest.Mock;
    buscarPagamentosPorReferencia: jest.Mock;
  };
  let orderService: { confirmarPagamentoOnline: jest.Mock };
  let repo: {
    findPedidoByNunota: jest.Mock;
    findClienteOrcamento: jest.Mock;
  };
  let sankhya: { queryFirst: jest.Mock };

  // Banco em memória simulado para Prisma
  let settingsMap: Map<string, string>;
  let mpOrders: Map<number, any>;
  let mpTestOrders: Map<number, any>;
  let mpPayments: Map<bigint, any>;
  let mpWebhookEvents: Map<string, any>;
  let nextPaymentId: bigint;
  let nextEventId: bigint;

  const tokensSessao: Record<
    string,
    { sid: string; userId: bigint; codvend: number | null }
  > = {
    'token-empresa-a': { sid: 'sid-emp-a', userId: BigInt(1), codvend: 5 },
    'token-empresa-b': { sid: 'sid-emp-b', userId: BigInt(2), codvend: 5 },
    'token-empresa-sem-cnpj': {
      sid: 'sid-sem-cnpj',
      userId: BigInt(3),
      codvend: 5,
    },
    'token-empresa-cpf': { sid: 'sid-cpf', userId: BigInt(4), codvend: 5 },
    'token-vendedor': { sid: 'sid-vend', userId: BigInt(5), codvend: 5 },
    'token-admin': { sid: 'sid-adm', userId: BigInt(6), codvend: null },
    'token-empresa-teste': { sid: 'sid-emp-teste', userId: BigInt(7), codvend: 5 },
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
      user_integrations: [
        { type: 'company', seller_code: 5, erp_sync_id: '1001' },
      ],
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
      user_integrations: [
        { type: 'company', seller_code: 5, erp_sync_id: '2002' },
      ],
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
      user_integrations: [
        { type: 'company', seller_code: 5, erp_sync_id: '3003' },
      ],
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
      user_integrations: [
        { type: 'company', seller_code: 5, erp_sync_id: '4004' },
      ],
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
      permissions: [{ permission: PERMISSOES.ADMIN_CONFIG_GERENCIAR }],
      user_integrations: [],
    },
    '7': {
      id: BigInt(7),
      name: 'Empresa Piloto Teste LTDA',
      email: 'piloto@empresateste.com.br',
      documento: CNPJ_EMPRESA_TESTE,
      role: 'empresa',
      released: true,
      permissions: [
        { permission: PERMISSOES.PEDIDOS_CRIAR },
        { permission: PERMISSOES.PEDIDOS_VER },
      ],
      user_integrations: [
        { type: 'company', seller_code: 5, erp_sync_id: '7007' },
      ],
    },
  };

  const pedidosErp = new Map<number, any>();
  const clientesErp = new Map<number, any>();

  const envBackup = { ...process.env };

  /** Helper para habilitar o ramo produção nos testes R3 (simulando liberação futura). */
  function habilitarRamoProducaoParaTeste(
    metodoPedido3369100: 'cartao' | 'pix' | 'boleto' = 'pix',
  ) {
    jest.spyOn(settingsService, 'modoProducaoLiberado').mockReturnValue(true);
    settingsMap.set(MERCADOPAGO_CHAVES.ativo, 'S');
    settingsMap.set(MERCADOPAGO_CHAVES.modo, 'producao');

    const codtip =
      metodoPedido3369100 === 'cartao'
        ? 501
        : metodoPedido3369100 === 'pix'
          ? 502
          : 503;

    const p = pedidosErp.get(3369100);
    if (p) {
      p.codtipvenda = codtip;
      p.codtipoper = 1000;
    }

    mpOrders.set(3369100, {
      nunota: 3369100,
      codparc: 1001,
      metodo: metodoPedido3369100,
      codtipvenda: codtip,
      status: 'aguardando_pagamento',
      mp_payment_id_aprovado: null,
      confirmado_erp_em: null,
      ultimo_erro_erp: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
  }

  /** Helper para configurar o modo teste ativo (T1-T6). */
  function configurarModoTesteAtivo() {
    settingsMap.set(MERCADOPAGO_CHAVES.ativo, 'S');
    settingsMap.set(MERCADOPAGO_CHAVES.modo, 'teste');
    settingsMap.set(MERCADOPAGO_CHAVES.cnpj_teste, CNPJ_EMPRESA_TESTE);
    settingsMap.set(
      MERCADOPAGO_CHAVES.teste_access_token,
      TESTE_ACCESS_TOKEN_MOCK,
    );
    settingsMap.set(MERCADOPAGO_CHAVES.teste_public_key, TESTE_PUBLIC_KEY_MOCK);
    settingsMap.set(
      MERCADOPAGO_CHAVES.teste_webhook_secret,
      TESTE_WEBHOOK_SECRET_MOCK,
    );
  }

  beforeEach(async () => {
    process.env.API_KEY = API_KEY_TESTE;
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
    mpTestOrders = new Map();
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
    clientesErp.set(7007, {
      codparc: 7007,
      razaosocial: 'EMPRESA PILOTO TESTE LTDA',
      nomeparc: 'EMPRESA PILOTO TESTE',
      cgc_cpf: CNPJ_EMPRESA_TESTE,
      email: 'piloto@empresateste.com.br',
      emailnfe: 'nfe@empresateste.com.br',
      tipo_logradouro: 'RUA',
      logradouro: 'PILOTO',
      numend: '100',
      bairro: 'SETOR SUL',
      cidade: 'GOIANIA',
      uf: 'GO',
      cep: '74080010',
    });

    const prismaMock = {
      users: {
        findUnique: jest.fn(
          async ({ where }: any) => usuariosDb[String(where.id)] ?? null,
        ),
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
        findUnique: jest.fn(
          async ({ where }: any) => mpOrders.get(where.nunota) ?? null,
        ),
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
      mercadopago_test_orders: {
        findUnique: jest.fn(
          async ({ where }: any) => mpTestOrders.get(where.nunota) ?? null,
        ),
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
        findFirst: jest.fn(async ({ where }: any) => {
          const filtrados = [...mpPayments.values()]
            .filter((p) => {
              if (where.nunota !== undefined && p.nunota !== where.nunota)
                return false;
              if (where.status !== undefined) {
                if (typeof where.status === 'string' && p.status !== where.status)
                  return false;
                if (
                  where.status?.in &&
                  !where.status.in.includes(p.status)
                )
                  return false;
              }
              return true;
            })
            .sort((a, b) => Number(b.id - a.id));
          return filtrados[0] ?? null;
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
        const match = sql.match(/where c\.nunota = (-?\d+)/i);
        if (!match) return null;
        const p = pedidosErp.get(Number(match[1]));
        if (!p) return null;
        return { codvend: p.codvend, codparc: p.codparc, da_carteira: 1 };
      }),
    };

    repo = {
      findPedidoByNunota: jest.fn(
        async (nunota: number) => pedidosErp.get(nunota) ?? null,
      ),
      findClienteOrcamento: jest.fn(
        async (codparc: number) => clientesErp.get(codparc) ?? null,
      ),
    };

    orderService = {
      confirmarPagamentoOnline: jest.fn(async (nunota: number) => {
        const p = pedidosErp.get(nunota);
        if (p) {
          p.ad_offline = null;
          p.statusnota = 'L';
        }
        return { nunota, ja_confirmado: false, pedido: p };
      }),
    };

    mpClient = {
      criarPagamento: jest.fn(),
      consultarPagamento: jest.fn(),
      buscarPagamentosPorReferencia: jest.fn(async () => []),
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

    settingsService = moduleRef.get(SettingsService);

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

  describe('T1 / T2 / T3 / T4 / T5 / T6 — Chave geral, modo teste, CNPJ restrito e pedido sem escrita no ERP', () => {
    it('T1: chave desligada -> config tudo false, POST pagamento 409; webhook continua atualizando pagamento já registrado sem criar novo', async () => {
      configurarModoTesteAtivo();
      settingsMap.delete(MERCADOPAGO_CHAVES.ativo); // desligada!

      const cfg = await request(app.getHttpServer())
        .get('/api/payments/mercadopago/config')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-teste')
        .expect(200);

      expect(cfg.body.data).toEqual({
        public_key: null,
        meios: { cartao: false, pix: false, boleto: false },
        teste: false,
      });

      const res = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-teste')
        .send({ nunota: -1, metodo: 'pix' })
        .expect(409);
      expect(res.body.error).toBe('meio de pagamento indisponível');
      expect(mpClient.criarPagamento).not.toHaveBeenCalled();

      // Pagamento JÁ registrado continua sendo atualizado pelo webhook mesmo com a chave desligada!
      mpOrders.set(-1, {
        nunota: -1,
        codparc: 7007,
        metodo: 'pix',
        codtipvenda: 0,
        status: 'aguardando_pagamento',
        mp_payment_id_aprovado: null,
        confirmado_erp_em: null,
        ultimo_erro_erp: null,
      });
      mpTestOrders.set(-1, { nunota: -1, codparc: 7007, valor: 150 });
      mpPayments.set(1n, {
        id: 1n,
        nunota: -1,
        codparc: 7007,
        user_id: 7n,
        metodo: 'pix',
        idempotency_key: 'k-ja-registrado',
        mp_payment_id: '777001',
        status: 'pending',
        status_detail: null,
        valor: 150,
        parcelas: 1,
        payment_method_id: 'pix',
        pix_qr_code: 'qr',
        pix_qr_code_base64: null,
        boleto_url: null,
        boleto_linha_digitavel: null,
        expira_em: null,
        aprovado_em: null,
        created_at: new Date(),
      });

      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 777001,
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: 150,
        external_reference: '-1',
        date_approved: '2026-12-02T19:00:00.000Z',
      });

      const sig = assinarWebhook({
        dataId: '777001',
        requestId: 'req-t1-off',
        secret: TESTE_WEBHOOK_SECRET_MOCK,
      });
      const wh = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=777001&type=payment')
        .set('x-request-id', 'req-t1-off')
        .set('x-signature', sig)
        .send({
          id: 'notif-t1',
          type: 'payment',
          action: 'payment.updated',
          data: { id: '777001' },
        })
        .expect(200);

      expect(wh.body.data.resultado).toBe('confirmado_teste');
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();

      // Webhook de pagamento NÃO registrado com chave desligada não cria linha nova!
      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 777999,
        status: 'pending',
        transaction_amount: 150,
        external_reference: '-1',
      });
      const sigNovo = assinarWebhook({
        dataId: '777999',
        requestId: 'req-t1-new',
        secret: TESTE_WEBHOOK_SECRET_MOCK,
      });
      await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=777999&type=payment')
        .set('x-request-id', 'req-t1-new')
        .set('x-signature', sigNovo)
        .send({
          id: 'notif-t1-new',
          type: 'payment',
          action: 'payment.created',
          data: { id: '777999' },
        })
        .expect(200);

      expect(mpPayments.size).toBe(1);
    });

    it('T2: modo producao em runtime real responde tudo false no config e 409 "meio de pagamento indisponível"', async () => {
      settingsMap.set(MERCADOPAGO_CHAVES.ativo, 'S');
      settingsMap.set(MERCADOPAGO_CHAVES.modo, 'producao');

      const cfg = await request(app.getHttpServer())
        .get('/api/payments/mercadopago/config')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .expect(200);

      expect(cfg.body.data).toEqual({
        public_key: null,
        meios: { cartao: false, pix: false, boleto: false },
        teste: false,
      });

      const res = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix' })
        .expect(409);

      expect(res.body.error).toBe('meio de pagamento indisponível');
      expect(mpClient.criarPagamento).not.toHaveBeenCalled();
    });

    it('T3/T4/T5/T6: empresa de teste usa credenciais de teste, paga nunota negativo sem tocar no ERP e isola outras empresas', async () => {
      configurarModoTesteAtivo();
      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const errSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      // 1) Empresa de teste vê public_key de TESTE, meios true e teste: true (sem vazar segredos!)
      const cfgTeste = await request(app.getHttpServer())
        .get('/api/payments/mercadopago/config')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-teste')
        .expect(200);

      expect(cfgTeste.body.data).toEqual({
        public_key: TESTE_PUBLIC_KEY_MOCK,
        meios: { cartao: true, pix: true, boleto: true },
        teste: true,
      });
      expect(JSON.stringify(cfgTeste.body)).not.toContain(TESTE_ACCESS_TOKEN_MOCK);
      expect(JSON.stringify(cfgTeste.body)).not.toContain(TESTE_WEBHOOK_SECRET_MOCK);

      // 2) Outra empresa recebe tudo false, teste: false e 409 "meio de pagamento indisponível"
      const cfgOutra = await request(app.getHttpServer())
        .get('/api/payments/mercadopago/config')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .expect(200);

      expect(cfgOutra.body.data).toEqual({
        public_key: null,
        meios: { cartao: false, pix: false, boleto: false },
        teste: false,
      });

      const resOutra = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: -1, metodo: 'cartao', token: 'tok', payment_method_id: 'visa' })
        .expect(409);
      expect(resOutra.body.error).toBe('meio de pagamento indisponível');

      // 3) Pedido de teste (-1) criado localmente pela empresa de teste
      mpOrders.set(-1, {
        nunota: -1,
        codparc: 7007,
        metodo: 'cartao',
        codtipvenda: 0,
        status: 'aguardando_pagamento',
        mp_payment_id_aprovado: null,
        confirmado_erp_em: null,
        ultimo_erro_erp: null,
      });
      mpTestOrders.set(-1, {
        nunota: -1,
        codparc: 7007,
        codemp: 1,
        codvend: 5,
        valor: 199.9,
      });

      // Outra empresa não consegue consultar nunota negativo (403, sem consultar ERP!)
      sankhya.queryFirst.mockClear();
      await request(app.getHttpServer())
        .get('/api/payments/mercadopago/orders/-1')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .expect(403);
      expect(sankhya.queryFirst).not.toHaveBeenCalled();

      // Empresa de teste paga com cartão aprovado no sandbox -> usa TESTE_ACCESS_TOKEN e NUNCA chama ERP!
      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 800001,
        status: 'approved',
        status_detail: 'accredited',
        payment_method_id: 'visa',
        installments: 1,
        transaction_amount: 199.9,
        external_reference: '-1',
        date_approved: '2026-12-02T20:00:00.000Z',
      });

      const resPag = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-teste')
        .send({
          nunota: -1,
          metodo: 'cartao',
          token: 'tok-sandbox-123',
          payment_method_id: 'visa',
          installments: 1,
        })
        .expect(200);

      expect(mpClient.criarPagamento).toHaveBeenCalledWith(
        expect.objectContaining({
          accessToken: TESTE_ACCESS_TOKEN_MOCK,
          payload: expect.objectContaining({
            transaction_amount: 199.9,
            external_reference: '-1',
          }),
        }),
      );
      expect(resPag.body.data.teste).toBe(true);
      expect(resPag.body.data.pedido_confirmado).toBe(true);
      expect(mpOrders.get(-1).status).toBe('confirmado_teste');
      expect(mpOrders.get(-1).confirmado_erp_em).toBeNull();
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();
      expect(repo.findPedidoByNunota).not.toHaveBeenCalled();

      // Consulta do pedido negativo pelo dono devolve teste: true e pedido_confirmado: true
      const consulta = await request(app.getHttpServer())
        .get('/api/payments/mercadopago/orders/-1')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-teste')
        .expect(200);

      expect(consulta.body.data.teste).toBe(true);
      expect(consulta.body.data.pedido_confirmado).toBe(true);
      expect(consulta.body.data.confirmado_erp_em).toBeNull();

      // Nenhum segredo de teste vazou em logs!
      const todosLogs = [
        ...logSpy.mock.calls,
        ...warnSpy.mock.calls,
        ...errSpy.mock.calls,
      ].join(' ');
      expect(todosLogs).not.toContain(TESTE_ACCESS_TOKEN_MOCK);
      expect(todosLogs).not.toContain(TESTE_WEBHOOK_SECRET_MOCK);
    });

    it('T3/T5: webhook em modo teste valida EXCLUSIVAMENTE com segredo de teste (rejeita segredo de produção com 401)', async () => {
      configurarModoTesteAtivo();

      // Assinado com segredo de PRODUÇÃO -> 401!
      const sigProd = assinarWebhook({
        dataId: '800002',
        requestId: 'req-prod-secret',
        secret: WEBHOOK_SECRET_MOCK,
      });
      await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=800002&type=payment')
        .set('x-request-id', 'req-prod-secret')
        .set('x-signature', sigProd)
        .send({ id: 'notif-wrong', type: 'payment', data: { id: '800002' } })
        .expect(401);

      expect(mpClient.consultarPagamento).not.toHaveBeenCalled();
    });

    it('Rodada 4 (item 2): modo teste + nunota > 0 aprovado via webhook ignora sem confirmar no ERP; nunota < 0 segue confirmando localmente', async () => {
      configurarModoTesteAtivo();
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const errSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      // Linha de produção pendente (nunota > 0) em mercadopago_orders com mesmo valor do ERP (459.9)
      mpOrders.set(3369100, {
        nunota: 3369100,
        codparc: 1001,
        metodo: 'pix',
        codtipvenda: 502,
        status: 'aguardando_pagamento',
        mp_payment_id_aprovado: null,
        confirmado_erp_em: null,
        ultimo_erro_erp: null,
        created_at: new Date(),
        updated_at: new Date(),
      });

      // Caso A: pagamento aprovado na conta de TESTE com external_reference = nunota real (sem pagamento local)
      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 880001,
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: 459.9,
        external_reference: '3369100',
        date_approved: '2026-12-02T20:30:00.000Z',
      });

      const sigA = assinarWebhook({
        dataId: '880001',
        requestId: 'req-teste-prod-a',
        secret: TESTE_WEBHOOK_SECRET_MOCK,
      });
      const resA = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=880001&type=payment')
        .set('x-request-id', 'req-teste-prod-a')
        .set('x-signature', sigA)
        .send({ id: 'notif-teste-prod-a', type: 'payment', data: { id: '880001' } })
        .expect(200);

      expect(resA.body.data).toMatchObject({
        recebido: true,
        ignorado: true,
        status: 'approved',
        resultado: 'ignorado_modo_teste',
        teste: true,
      });
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();
      expect(repo.findPedidoByNunota).not.toHaveBeenCalled();
      expect(mpOrders.get(3369100).status).toBe('aguardando_pagamento');
      expect(mpPayments.size).toBe(0);
      expect(mpWebhookEvents.get('notif:notif-teste-prod-a:payment:880001')).toMatchObject({
        processado: true,
        resultado: 'ignorado_modo_teste',
        nunota: 3369100,
      });

      // Caso B: linha de produção já existente em mercadopago_payments (nunota > 0)
      mpPayments.set(70n, {
        id: 70n,
        nunota: 3369100,
        codparc: 1001,
        user_id: 1n,
        metodo: 'pix',
        idempotency_key: 'k-prod-pendente',
        mp_payment_id: '880002',
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
        valor: 459.9,
        parcelas: 1,
        created_at: new Date(),
        updated_at: new Date(),
      });

      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 880002,
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: 459.9,
        external_reference: '3369100',
        date_approved: '2026-12-02T20:31:00.000Z',
      });

      const sigB = assinarWebhook({
        dataId: '880002',
        requestId: 'req-teste-prod-b',
        secret: TESTE_WEBHOOK_SECRET_MOCK,
      });
      const resB = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=880002&type=payment')
        .set('x-request-id', 'req-teste-prod-b')
        .set('x-signature', sigB)
        .send({ id: 'notif-teste-prod-b', type: 'payment', data: { id: '880002' } })
        .expect(200);

      expect(resB.body.data).toMatchObject({
        recebido: true,
        ignorado: true,
        resultado: 'ignorado_modo_teste',
        teste: true,
      });
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();
      expect(mpPayments.get(70n).status).toBe('pending');
      expect(mpOrders.get(3369100).status).toBe('aguardando_pagamento');

      // Caso C: modo teste + nunota < 0 continua confirmando localmente (sem ERP)
      mpOrders.set(-77, {
        nunota: -77,
        codparc: 7007,
        metodo: 'pix',
        codtipvenda: 0,
        status: 'aguardando_pagamento',
        mp_payment_id_aprovado: null,
        confirmado_erp_em: null,
        ultimo_erro_erp: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      mpTestOrders.set(-77, {
        nunota: -77,
        codparc: 7007,
        codemp: 1,
        codvend: 5,
        valor: 150.0,
        observacao: null,
        itens: [],
      });

      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 880003,
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: 150.0,
        external_reference: '-77',
        date_approved: '2026-12-02T20:32:00.000Z',
      });

      const sigC = assinarWebhook({
        dataId: '880003',
        requestId: 'req-teste-neg',
        secret: TESTE_WEBHOOK_SECRET_MOCK,
      });
      const resC = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=880003&type=payment')
        .set('x-request-id', 'req-teste-neg')
        .set('x-signature', sigC)
        .send({ id: 'notif-teste-neg', type: 'payment', data: { id: '880003' } })
        .expect(200);

      expect(resC.body.data).toMatchObject({
        recebido: true,
        status: 'approved',
        resultado: 'confirmado_teste',
        teste: true,
      });
      expect(mpOrders.get(-77).status).toBe('confirmado_teste');
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();

      // Logs sem segredo
      const todosLogs = [...warnSpy.mock.calls, ...errSpy.mock.calls].join(' ');
      expect(todosLogs).toContain('modo teste');
      expect(todosLogs).not.toContain(TESTE_ACCESS_TOKEN_MOCK);
      expect(todosLogs).not.toContain(TESTE_WEBHOOK_SECRET_MOCK);
      expect(todosLogs).not.toContain(ACCESS_TOKEN_MOCK);
      expect(todosLogs).not.toContain(WEBHOOK_SECRET_MOCK);
    });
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
      habilitarRamoProducaoParaTeste('pix');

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

    it('permite empresa com CNPJ consultar config sem vazar segredos (ramo produção mockado)', async () => {
      habilitarRamoProducaoParaTeste('pix');

      const res = await request(app.getHttpServer())
        .get('/api/payments/mercadopago/config')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .expect(200);

      expect(res.body.data).toEqual({
        public_key: PUBLIC_KEY_MOCK,
        meios: { cartao: true, pix: true, boleto: true },
        teste: false,
      });
      expect(JSON.stringify(res.body)).not.toContain(ACCESS_TOKEN_MOCK);
      expect(JSON.stringify(res.body)).not.toContain(WEBHOOK_SECRET_MOCK);
    });
  });

  describe('D2 — Posse e valor do ERP', () => {
    it('retorna 403 se a empresa tentar pagar pedido de outra empresa', async () => {
      habilitarRamoProducaoParaTeste('pix');

      await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369200, metodo: 'pix' })
        .expect(403);

      expect(mpClient.criarPagamento).not.toHaveBeenCalled();
    });

    it('rejeita tentativa de enviar valor/amount pelo cliente (forbidNonWhitelisted)', async () => {
      habilitarRamoProducaoParaTeste('pix');

      const res = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix', valor: 0.01 });

      expect(res.status).toBe(412);
      expect(mpClient.criarPagamento).not.toHaveBeenCalled();
    });
  });

  describe('D5 — Meio indisponível sem CODTIPVENDA / credenciais (ramo produção)', () => {
    it('retorna false no config e 409 "meio de pagamento indisponível" ao tentar pagar', async () => {
      habilitarRamoProducaoParaTeste('pix');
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
      habilitarRamoProducaoParaTeste('cartao');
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
      habilitarRamoProducaoParaTeste('cartao');

      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 900001,
        status: 'approved',
        status_detail: 'accredited',
        payment_method_id: 'visa',
        issuer_id: '24',
        installments: 3,
        transaction_amount: 459.9,
        external_reference: '3369100',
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
      expect(mpClient.criarPagamento.mock.calls[0][0].payload).not.toHaveProperty(
        'date_of_expiration',
      );
      expect(orderService.confirmarPagamentoOnline).toHaveBeenCalledTimes(1);
      expect(orderService.confirmarPagamentoOnline).toHaveBeenCalledWith(3369100);
      expect(res.body.data.status).toBe('approved');
      expect(res.body.data.pedido_confirmado).toBe(true);
      expect(res.body.data.teste).toBe(false);
    });

    it('D1: cartão recusado não confirma pedido e permite nova tentativa no MESMO pedido com novo X-Idempotency-Key', async () => {
      habilitarRamoProducaoParaTeste('cartao');

      mpClient.criarPagamento
        .mockResolvedValueOnce({
          id: 900002,
          status: 'rejected',
          status_detail: 'cc_rejected_insufficient_amount',
          payment_method_id: 'master',
          installments: 1,
          transaction_amount: 459.9,
          external_reference: '3369100',
        })
        .mockResolvedValueOnce({
          id: 900003,
          status: 'approved',
          status_detail: 'accredited',
          payment_method_id: 'visa',
          installments: 1,
          transaction_amount: 459.9,
          external_reference: '3369100',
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
      habilitarRamoProducaoParaTeste('pix');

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
      habilitarRamoProducaoParaTeste('boleto');

      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 920001,
        status: 'pending',
        status_detail: 'pending_waiting_payment',
        payment_method_id: 'bolbradesco',
        date_of_expiration: '2026-12-05T23:59:59.000Z',
        transaction_details: {
          external_resource_url:
            'https://www.mercadopago.com.br/payments/920001/ticket',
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
      habilitarRamoProducaoParaTeste('boleto');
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

  describe('F1 / F2 / F3 / F5 / F6 / F7 — Correções dos achados do parecer do #93', () => {
    it('F1: cartão aprovado na hora com transaction_amount divergente vai para revisao_manual sem confirmarNota', async () => {
      habilitarRamoProducaoParaTeste('cartao');
      const errSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 950099,
        status: 'approved',
        status_detail: 'accredited',
        payment_method_id: 'visa',
        installments: 1,
        transaction_amount: 100.0, // pedido vale 459.9!
        external_reference: '3369100',
        date_approved: '2026-12-02T20:00:00.000Z',
      });

      const res = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({
          nunota: 3369100,
          metodo: 'cartao',
          token: 'tok-div',
          payment_method_id: 'visa',
          installments: 1,
        })
        .expect(200);

      expect(res.body.data.pedido_confirmado).toBe(false);
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();
      expect(mpOrders.get(3369100).status).toBe('revisao_manual');
      expect(errSpy).toHaveBeenCalled();
    });

    it('F1: divergência de valor ou external_reference no webhook vai para revisao_manual (HTTP 200, sem confirmarNota)', async () => {
      habilitarRamoProducaoParaTeste('pix');
      const errSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      // Pedido no ERP vale R$ 5.000,00, mas o MP aprovou R$ 100,00!
      pedidosErp.get(3369100).vlrnota = 5000.0;
      mpPayments.set(1n, {
        id: 1n,
        nunota: 3369100,
        codparc: 1001,
        user_id: 1n,
        metodo: 'pix',
        idempotency_key: 'k-div',
        mp_payment_id: '950001',
        status: 'pending',
        valor: 100.0,
        parcelas: 1,
        created_at: new Date(),
      });

      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 950001,
        status: 'approved',
        transaction_amount: 100.0,
        external_reference: '3369100',
      });

      const sig = assinarWebhook({ dataId: '950001', requestId: 'req-div-1' });
      const res = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=950001&type=payment')
        .set('x-request-id', 'req-div-1')
        .set('x-signature', sig)
        .send({ id: 'notif-div-1', type: 'payment', data: { id: '950001' } })
        .expect(200);

      expect(res.body.data.resultado).toBe('revisao_manual');
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();
      expect(mpOrders.get(3369100).status).toBe('revisao_manual');
      expect(mpWebhookEvents.get('notif:notif-div-1:payment:950001').processado).toBe(true);
      expect(mpWebhookEvents.get('notif:notif-div-1:payment:950001').resultado).toBe('revisao_manual');
      expect(errSpy).toHaveBeenCalled();
      expect(errSpy.mock.calls.join(' ')).not.toContain(ACCESS_TOKEN_MOCK);
    });

    it('F1: webhook de pagamento cujo nunota não existe mais responde 200 com resultado pedido_inexistente (nunca 404/5xx)', async () => {
      habilitarRamoProducaoParaTeste('pix');
      const errSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      pedidosErp.delete(3369100); // rascunho sumiu do ERP!
      mpPayments.set(1n, {
        id: 1n,
        nunota: 3369100,
        codparc: 1001,
        user_id: 1n,
        metodo: 'pix',
        idempotency_key: 'k-missing',
        mp_payment_id: '950002',
        status: 'pending',
        valor: 459.9,
        parcelas: 1,
        created_at: new Date(),
      });

      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 950002,
        status: 'approved',
        transaction_amount: 459.9,
        external_reference: '3369100',
      });

      const sig = assinarWebhook({ dataId: '950002', requestId: 'req-miss' });
      const res = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=950002&type=payment')
        .set('x-request-id', 'req-miss')
        .set('x-signature', sig)
        .send({ id: 'notif-miss', type: 'payment', data: { id: '950002' } })
        .expect(200);

      expect(res.body.data.resultado).toBe('pedido_inexistente');
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();
      expect(mpWebhookEvents.get('notif:notif-miss:payment:950002')).toMatchObject({
        processado: true,
        resultado: 'pedido_inexistente',
      });
      expect(errSpy).toHaveBeenCalled();
    });

    it('F2: cartão aprovado com erro no ERP devolve mensagem segura (HTTP 200) e segunda cobrança devolve 409 "pedido já possui pagamento aprovado"', async () => {
      habilitarRamoProducaoParaTeste('cartao');
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      orderService.confirmarPagamentoOnline.mockRejectedValueOnce(
        new ServiceUnavailableException('ERP fora do ar'),
      );
      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 960001,
        status: 'approved',
        status_detail: 'accredited',
        payment_method_id: 'visa',
        installments: 1,
        transaction_amount: 459.9,
        external_reference: '3369100',
        date_approved: '2026-12-02T20:00:00.000Z',
      });

      const r1 = await request(app.getHttpServer())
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

      expect(r1.body.data.status).toBe('approved');
      expect(r1.body.data.pedido_confirmado).toBe(false);
      expect(r1.body.data.mensagem).toContain('Pagamento aprovado');
      expect(mpOrders.get(3369100).status).toBe('erro_confirmacao_erp');
      expect(mpOrders.get(3369100).mp_payment_id_aprovado).toBe('960001');

      // Segunda tentativa de pagamento após erro_confirmacao_erp -> 409!
      const r2 = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({
          nunota: 3369100,
          metodo: 'cartao',
          token: 'tok-segundo',
          payment_method_id: 'visa',
          installments: 1,
        })
        .expect(409);

      expect(r2.body.error).toBe('pedido já possui pagamento aprovado');
      expect(mpClient.criarPagamento).toHaveBeenCalledTimes(1);
    });

    it('F3: criarPagamento recusa (409 "pedido não aceita este pagamento") sem mercadopago_orders, método diferente, codtipvenda errado ou TOP 1008', async () => {
      habilitarRamoProducaoParaTeste('pix');

      // 1) Sem linha em mercadopago_orders -> 409 (sem upsert!)
      mpOrders.delete(3369100);
      const rSemOrder = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix' })
        .expect(409);
      expect(rSemOrder.body.error).toBe('pedido não aceita este pagamento');
      expect(mpOrders.has(3369100)).toBe(false);

      // 2) Método diferente do registrado em mercadopago_orders -> 409
      habilitarRamoProducaoParaTeste('pix');
      const rMetodoDif = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({
          nunota: 3369100,
          metodo: 'cartao',
          token: 'tok-x',
          payment_method_id: 'visa',
        })
        .expect(409);
      expect(rMetodoDif.body.error).toBe('pedido não aceita este pagamento');

      // 3) codtipvenda do ERP diferente da setting do meio -> 409
      habilitarRamoProducaoParaTeste('pix');
      pedidosErp.get(3369100).codtipvenda = 343;
      const rCodtip = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix' })
        .expect(409);
      expect(rCodtip.body.error).toBe('pedido não aceita este pagamento');

      // 4) TOP 1008 (rascunho do vendedor) -> 409
      habilitarRamoProducaoParaTeste('pix');
      pedidosErp.get(3369100).codtipoper = 1008;
      const rTop = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix' })
        .expect(409);
      expect(rTop.body.error).toBe('pedido não aceita este pagamento');

      expect(mpClient.criarPagamento).not.toHaveBeenCalled();
    });

    it('F5: timeout na criação consulta MP por external_reference e reaproveita a MESMA idempotency_key na nova tentativa', async () => {
      habilitarRamoProducaoParaTeste('pix');
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      // Tentativa 1: timeout de 20s (ServiceUnavailableException)
      mpClient.criarPagamento
        .mockRejectedValueOnce(
          new ServiceUnavailableException('Mercado Pago temporariamente indisponível.'),
        )
        .mockResolvedValueOnce({
          id: 970001,
          status: 'pending',
          status_detail: 'pending_waiting_transfer',
          payment_method_id: 'pix',
          point_of_interaction: {
            transaction_data: { qr_code: 'pix-ok', qr_code_base64: 'b64' },
          },
        });

      await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix' })
        .expect(503);

      // Tentativa 2: consulta por external_reference = '3369100' antes e REUSA a mesma idempotencyKey!
      mpClient.buscarPagamentosPorReferencia.mockResolvedValueOnce([]);

      await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix' })
        .expect(200);

      expect(mpClient.buscarPagamentosPorReferencia).toHaveBeenCalledWith({
        accessToken: ACCESS_TOKEN_MOCK,
        externalReference: '3369100',
      });
      const key1 = mpClient.criarPagamento.mock.calls[0][0].idempotencyKey;
      const key2 = mpClient.criarPagamento.mock.calls[1][0].idempotencyKey;
      expect(key1).toBeTruthy();
      expect(key2).toBe(key1);
    });

    it('F5: se consulta por external_reference após timeout já encontrar aprovado no MP, reconcilia sem cobrar duas vezes', async () => {
      habilitarRamoProducaoParaTeste('cartao');
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      mpClient.criarPagamento.mockRejectedValueOnce(
        new ServiceUnavailableException('Timeout 20s'),
      );

      await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({
          nunota: 3369100,
          metodo: 'cartao',
          token: 'tok-1',
          payment_method_id: 'visa',
        })
        .expect(503);

      // MP já tinha aprovado a cobrança apesar do timeout!
      mpClient.buscarPagamentosPorReferencia.mockResolvedValueOnce([
        {
          id: 970555,
          status: 'approved',
          status_detail: 'accredited',
          transaction_amount: 459.9,
          external_reference: '3369100',
          date_approved: '2026-12-02T20:05:00.000Z',
        },
      ]);

      const r2 = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({
          nunota: 3369100,
          metodo: 'cartao',
          token: 'tok-2',
          payment_method_id: 'visa',
        })
        .expect(409);

      expect(r2.body.error).toBe('pedido já possui pagamento aprovado');
      expect(mpClient.criarPagamento).toHaveBeenCalledTimes(1);
      expect(orderService.confirmarPagamentoOnline).toHaveBeenCalledWith(3369100);
    });

    it('F5: webhook de pagamento desconhecido com external_reference = nunota válido reconcilia e confirma; sem referência não marca processado: true', async () => {
      habilitarRamoProducaoParaTeste('pix');

      // Pagamento não existe em mercadopago_payments (ex.: timeout antes de salvar mp_payment_id)
      // mas external_reference = '3369100' existe em mercadopago_orders!
      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 975001,
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: 459.9,
        external_reference: '3369100',
        date_approved: '2026-12-02T20:10:00.000Z',
      });

      const sig = assinarWebhook({ dataId: '975001', requestId: 'req-reconc' });
      const res = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=975001&type=payment')
        .set('x-request-id', 'req-reconc')
        .set('x-signature', sig)
        .send({ id: 'notif-reconc', type: 'payment', data: { id: '975001' } })
        .expect(200);

      expect(res.body.data.resultado).toBe('confirmado_erp');
      expect(orderService.confirmarPagamentoOnline).toHaveBeenCalledWith(3369100);
      expect(
        [...mpPayments.values()].some((p) => p.mp_payment_id === '975001'),
      ).toBe(true);

      // Pagamento desconhecido sem external_reference válida: NÃO marca processado: true!
      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 975999,
        status: 'pending',
        external_reference: 'ref-estranha-nao-numerica',
      });
      const sigDesc = assinarWebhook({ dataId: '975999', requestId: 'req-unk' });
      await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=975999&type=payment')
        .set('x-request-id', 'req-unk')
        .set('x-signature', sigDesc)
        .send({ id: 'notif-unk', type: 'payment', data: { id: '975999' } })
        .expect(200);

      expect(mpWebhookEvents.get('notif:notif-unk:payment:975999')).toMatchObject({
        processado: false,
        resultado: 'pagamento_nao_encontrado',
      });
    });

    it('F6: rota admin protegida reprocessa confirmação ERP de pedido preso em erro_confirmacao_erp', async () => {
      habilitarRamoProducaoParaTeste('cartao');
      mpOrders.set(3369100, {
        nunota: 3369100,
        codparc: 1001,
        metodo: 'cartao',
        codtipvenda: 501,
        status: 'erro_confirmacao_erp',
        mp_payment_id_aprovado: '980001',
        confirmado_erp_em: null,
        ultimo_erro_erp: 'ERP indisponível',
      });

      // Empresa sem permissão admin -> 403; anônimo -> 401
      await request(app.getHttpServer())
        .post('/api/payments/mercadopago/admin/orders/3369100/reprocessar')
        .set('X-API-KEY', API_KEY_TESTE)
        .expect(401);

      await request(app.getHttpServer())
        .post('/api/payments/mercadopago/admin/orders/3369100/reprocessar')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .expect(403);

      // Admin -> 200 e confirma no ERP
      const res = await request(app.getHttpServer())
        .post('/api/payments/mercadopago/admin/orders/3369100/reprocessar')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-admin')
        .expect(200);

      expect(res.body.data).toMatchObject({
        nunota: 3369100,
        status: 'confirmado_erp',
      });
      expect(orderService.confirmarPagamentoOnline).toHaveBeenCalledTimes(1);
      expect(mpOrders.get(3369100).status).toBe('confirmado_erp');
      expect(mpOrders.get(3369100).confirmado_erp_em).toBeInstanceOf(Date);
    });

    it('F7: recusa nova tentativa (409 devolvendo pagamento pendente válido) e marca segundo aprovado como pagamento_duplicado', async () => {
      habilitarRamoProducaoParaTeste('pix');
      const errSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      const futuro = new Date(Date.now() + 30 * 60_000).toISOString();
      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 990001,
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
        payment_method_id: 'pix',
        date_of_expiration: futuro,
        point_of_interaction: {
          transaction_data: { qr_code: 'qr-valido', qr_code_base64: 'b64' },
        },
      });

      await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix' })
        .expect(200);

      // Segunda tentativa enquanto Pix ainda é pending não expirado -> 409 devolvendo pagamento_pendente!
      const dupRes = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix' })
        .expect(409);

      expect(dupRes.body.pagamento_pendente).toMatchObject({
        mp_payment_id: '990001',
        status: 'pending',
        pix: expect.objectContaining({ qr_code: 'qr-valido' }),
      });
      expect(mpClient.criarPagamento).toHaveBeenCalledTimes(1);

      // Agora simula segundo pagamento distinto aprovado via webhook quando o pedido já tem 990001 aprovado:
      mpOrders.get(3369100).status = 'confirmado_erp';
      mpOrders.get(3369100).mp_payment_id_aprovado = '990001';
      mpOrders.get(3369100).confirmado_erp_em = new Date();
      mpPayments.set(2n, {
        id: 2n,
        nunota: 3369100,
        codparc: 1001,
        user_id: 1n,
        metodo: 'pix',
        idempotency_key: 'k-dup-2',
        mp_payment_id: '990002',
        status: 'pending',
        valor: 459.9,
        parcelas: 1,
        created_at: new Date(),
      });

      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 990002,
        status: 'approved',
        transaction_amount: 459.9,
        external_reference: '3369100',
      });

      const sig = assinarWebhook({ dataId: '990002', requestId: 'req-dup-pay' });
      const whDup = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=990002&type=payment')
        .set('x-request-id', 'req-dup-pay')
        .set('x-signature', sig)
        .send({ id: 'notif-dup-pay', type: 'payment', data: { id: '990002' } })
        .expect(200);

      expect(whDup.body.data.resultado).toBe('pagamento_duplicado');
      expect(mpWebhookEvents.get('notif:notif-dup-pay:payment:990002')).toMatchObject({
        processado: true,
        resultado: 'pagamento_duplicado',
      });
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();
      expect(errSpy).toHaveBeenCalled();
    });

    it('F7: Pix anterior expirado permite gerar nova tentativa de pagamento', async () => {
      habilitarRamoProducaoParaTeste('pix');

      mpPayments.set(99n, {
        id: 99n,
        nunota: 3369100,
        codparc: 1001,
        user_id: 1n,
        metodo: 'pix',
        idempotency_key: 'k-expirado',
        mp_payment_id: '991001',
        status: 'pending',
        valor: 459.9,
        parcelas: 1,
        expira_em: new Date(Date.now() - 60_000), // já expirado!
        created_at: new Date(),
      });

      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 991002,
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
        payment_method_id: 'pix',
        point_of_interaction: {
          transaction_data: { qr_code: 'qr-novo', qr_code_base64: 'b64' },
        },
      });

      const res = await request(app.getHttpServer())
        .post('/api/payments/mercadopago')
        .set('X-API-KEY', API_KEY_TESTE)
        .set('Authorization', 'Bearer token-empresa-a')
        .send({ nunota: 3369100, metodo: 'pix' })
        .expect(200);

      expect(res.body.data.mp_payment_id).toBe('991002');
      expect(mpPayments.get(99n).status).toBe('expired');
    });

    it('Rodada 4 (item 3): tentativa em creating expira após PRAZO_CREATING_MS (10 min), vira timeout_rede e reusa idempotency_key (relógio simulado)', async () => {
      habilitarRamoProducaoParaTeste('pix');
      const t0 = new Date('2026-12-02T21:00:00.000Z').getTime();

      jest.useFakeTimers({
        now: t0,
        doNotFake: [
          'nextTick',
          'setImmediate',
          'setTimeout',
          'clearTimeout',
          'setInterval',
          'clearInterval',
        ],
      });

      try {
        mpPayments.set(80n, {
          id: 80n,
          nunota: 3369100,
          codparc: 1001,
          user_id: 1n,
          metodo: 'pix',
          idempotency_key: 'k-creating-preso',
          mp_payment_id: null,
          status: 'creating',
          status_detail: null,
          valor: 459.9,
          parcelas: 1,
          expira_em: null,
          aprovado_em: null,
          pix_qr_code: null,
          pix_qr_code_base64: null,
          boleto_url: null,
          boleto_linha_digitavel: null,
          created_at: new Date(t0),
          updated_at: new Date(t0),
        });

        // Antes de completar 10 min (9 min): ainda bloqueia com 409 pagamento pendente.
        jest.setSystemTime(t0 + PRAZO_CREATING_MS - 60_000);
        await request(app.getHttpServer())
          .post('/api/payments/mercadopago')
          .set('X-API-KEY', API_KEY_TESTE)
          .set('Authorization', 'Bearer token-empresa-a')
          .send({ nunota: 3369100, metodo: 'pix' })
          .expect(409);

        expect(mpClient.criarPagamento).not.toHaveBeenCalled();
        expect(mpPayments.get(80n).status).toBe('creating');

        // Passados 10 min: trata como timeout_rede, consulta MP por external_reference (F5)
        // e reusa a MESMA idempotency_key sem devolver 409!
        jest.setSystemTime(t0 + PRAZO_CREATING_MS);
        mpClient.buscarPagamentosPorReferencia.mockResolvedValueOnce([]);
        mpClient.criarPagamento.mockResolvedValueOnce({
          id: 992001,
          status: 'pending',
          status_detail: 'pending_waiting_transfer',
          payment_method_id: 'pix',
          point_of_interaction: {
            transaction_data: { qr_code: 'qr-reusado', qr_code_base64: 'b64' },
          },
        });

        const res = await request(app.getHttpServer())
          .post('/api/payments/mercadopago')
          .set('X-API-KEY', API_KEY_TESTE)
          .set('Authorization', 'Bearer token-empresa-a')
          .send({ nunota: 3369100, metodo: 'pix' })
          .expect(200);

        expect(mpClient.buscarPagamentosPorReferencia).toHaveBeenCalledWith({
          accessToken: ACCESS_TOKEN_MOCK,
          externalReference: '3369100',
        });
        expect(mpClient.criarPagamento).toHaveBeenCalledTimes(1);
        expect(mpClient.criarPagamento.mock.calls[0][0].idempotencyKey).toBe(
          'k-creating-preso',
        );
        expect(res.body.data.mp_payment_id).toBe('992001');
        expect(mpPayments.get(80n).mp_payment_id).toBe('992001');
      } finally {
        jest.useRealTimers();
      }
    });

    it('Rodada 4 (item 4): failed 400 sem mp_payment_id NÃO é reconciliada com pagamento desconhecido no webhook', async () => {
      habilitarRamoProducaoParaTeste('cartao');

      // Tentativa local recusada com 400 pelo MP (sem mp_payment_id e sem status_detail timeout_rede)
      mpPayments.set(85n, {
        id: 85n,
        nunota: 3369100,
        codparc: 1001,
        user_id: 1n,
        metodo: 'cartao',
        idempotency_key: 'k-failed-400',
        mp_payment_id: null,
        status: 'failed',
        status_detail: 'Dados inválidos no pagamento.',
        valor: 459.9,
        parcelas: 1,
        created_at: new Date(),
        updated_at: new Date(),
      });

      // 1) Com chave DESLIGADA: não reconcilia na linha failed 400 e não cria nova -> pagamento_nao_encontrado
      settingsMap.delete(MERCADOPAGO_CHAVES.ativo);
      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 976001,
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
        transaction_amount: 459.9,
        external_reference: '3369100',
      });

      const sigOff = assinarWebhook({
        dataId: '976001',
        requestId: 'req-fail400-off',
      });
      const resOff = await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=976001&type=payment')
        .set('x-request-id', 'req-fail400-off')
        .set('x-signature', sigOff)
        .send({ id: 'notif-fail400-off', type: 'payment', data: { id: '976001' } })
        .expect(200);

      expect(resOff.body.data).toMatchObject({
        recebido: true,
        ignorado: true,
        motivo: 'pagamento_nao_encontrado',
      });
      expect(mpPayments.get(85n)).toMatchObject({
        mp_payment_id: null,
        status: 'failed',
        status_detail: 'Dados inválidos no pagamento.',
      });

      // 2) Com chave LIGADA: cria novo registro reconciliado, mantendo a linha failed 400 intacta
      settingsMap.set(MERCADOPAGO_CHAVES.ativo, 'S');
      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 976002,
        status: 'pending',
        status_detail: 'pending_waiting_transfer',
        transaction_amount: 459.9,
        external_reference: '3369100',
      });

      const sigOn = assinarWebhook({
        dataId: '976002',
        requestId: 'req-fail400-on',
      });
      await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=976002&type=payment')
        .set('x-request-id', 'req-fail400-on')
        .set('x-signature', sigOn)
        .send({ id: 'notif-fail400-on', type: 'payment', data: { id: '976002' } })
        .expect(200);

      // Linha failed 400 permanece intocada!
      expect(mpPayments.get(85n)).toMatchObject({
        mp_payment_id: null,
        status: 'failed',
        status_detail: 'Dados inválidos no pagamento.',
      });
      // Pagamento desconhecido foi salvo em registro separado (reconciled:976002)
      const reconciliado = [...mpPayments.values()].find(
        (p) => p.mp_payment_id === '976002',
      );
      expect(reconciliado).toBeDefined();
      expect(reconciliado.id).not.toBe(85n);
      expect(reconciliado.idempotency_key).toBe('reconciled:976002');
    });
  });

  describe('Webhook público, assinatura, ts 5min (B1/F9), consulta direta no MP, idempotência e D8', () => {
    it('funciona sem X-API-KEY e sem sessão, rejeitando assinatura inválida/ausente/expirada (>5 min) com 401', async () => {
      habilitarRamoProducaoParaTeste('pix');

      // Sem assinatura -> 401
      await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago')
        .send({
          id: 'evt-1',
          type: 'payment',
          action: 'payment.updated',
          data: { id: '910001' },
        })
        .expect(401);

      // Assinatura adulterada -> 401
      await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago')
        .set('x-request-id', 'req-bad')
        .set('x-signature', `ts=${tsAtualSegundos()},v1=${'0'.repeat(64)}`)
        .send({
          id: 'evt-1',
          type: 'payment',
          action: 'payment.updated',
          data: { id: '910001' },
        })
        .expect(401);

      // B1 / F9: assinatura criptograficamente válida mas ts com 6 minutos de atraso -> 401!
      const sigExpirada = assinarWebhook({
        dataId: '910001',
        requestId: 'req-expired',
        ts: tsAtualSegundos(-360),
      });
      await request(app.getHttpServer())
        .post('/api/webhooks/mercadopago?data.id=910001&type=payment')
        .set('x-request-id', 'req-expired')
        .set('x-signature', sigExpirada)
        .send({
          id: 'evt-exp',
          type: 'payment',
          action: 'payment.updated',
          data: { id: '910001' },
        })
        .expect(401);

      expect(mpClient.consultarPagamento).not.toHaveBeenCalled();
      expect(orderService.confirmarPagamentoOnline).not.toHaveBeenCalled();
    });

    it('D1: nunca confia no corpo do webhook; consulta GET /v1/payments/{id} antes de confirmar e garante idempotência', async () => {
      habilitarRamoProducaoParaTeste('pix');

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
        transaction_amount: 459.9,
        external_reference: '3369100',
      });

      const sig1 = assinarWebhook({ dataId: '910055', requestId: 'req-spoof' });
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
        transaction_amount: 459.9,
        external_reference: '3369100',
        date_approved: '2026-12-02T19:10:00.000Z',
      });

      const sig2 = assinarWebhook({ dataId: '910055', requestId: 'req-ok-1' });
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

      // 4) Reentrega idêntica do MESMO evento -> idempotente!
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

      // 5) Outro evento (id diferente) do MESMO pagamento aprovado -> lock atômico impede confirmar 2x!
      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 910055,
        status: 'approved',
        status_detail: 'accredited',
        transaction_amount: 459.9,
        external_reference: '3369100',
      });
      const sig3 = assinarWebhook({ dataId: '910055', requestId: 'req-ok-2' });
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
      habilitarRamoProducaoParaTeste('cartao');
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

      mpClient.criarPagamento.mockResolvedValueOnce({
        id: 930001,
        status: 'approved',
        status_detail: 'accredited',
        payment_method_id: 'visa',
        installments: 1,
        transaction_amount: 459.9,
        external_reference: '3369100',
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

      mpClient.consultarPagamento.mockResolvedValueOnce({
        id: 930001,
        status: 'refunded',
        status_detail: 'refunded',
        transaction_amount: 459.9,
        external_reference: '3369100',
      });

      const sig = assinarWebhook({ dataId: '930001', requestId: 'req-refund' });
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
      habilitarRamoProducaoParaTeste('pix');
      settingsMap.delete(MERCADOPAGO_CHAVES.webhook_secret);

      const sig = assinarWebhook({ dataId: '910001', requestId: 'req-nosecret' });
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
