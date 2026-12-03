import 'reflect-metadata';
import {
  BadRequestException,
  ForbiddenException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { OrderController } from './order.controller';
import { OrderService } from './order.service';
import {
  DEFAULT_ORDER_CREATE_THROTTLE_LIMIT,
  DEFAULT_ORDER_CREATE_THROTTLE_TTL_MS,
  lerInteiroPositivoEnv,
  lerJanelaCriacaoPedidoMs,
  lerLimiteCriacaoPedido,
  OrderCreateThrottlerGuard,
} from './order-create-throttler.guard';
import { CreateOrderDto } from './dto/create-order.dto';
import { SankhyaRepository, type Pedido } from '../sankhya/sankhya.repository';
import { SankhyaService } from '../sankhya/sankhya.service';
import { SettingsService } from '../settings/settings.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { AcessoService } from '../../common/auth/acesso.service';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { PERMISSOES } from '../admin/permissions.catalog';

const API_KEY = 'chave-de-teste-orders';
const TOKEN_CLIENTE_A = 'token-cliente-a';
const TOKEN_CLIENTE_B = 'token-cliente-b';
const TOKEN_CLIENTE_RATE_LIMIT = 'token-cliente-rate-limit';

type SubmissionRow = {
  id: bigint;
  uuid: string;
  nunota: number | null;
  revisao: number;
  created_at: Date;
  updated_at: Date;
};

/**
 * Tabela em memória de `order_submissions` aplicando a constraint `UNIQUE(uuid)`
 * definida em `004_create_order_submissions.sql:25-26` e `schema.prisma:125`.
 */
function criarTabelaSubmissions() {
  const porUuid = new Map<string, SubmissionRow>();
  let seq = 1n;

  return {
    reset() {
      porUuid.clear();
      seq = 1n;
    },
    size: () => porUuid.size,
    create: jest.fn(async ({ data }: { data: { uuid: string } }) => {
      if (porUuid.has(data.uuid)) {
        const erro = Object.assign(
          new Error('Unique constraint failed on the fields: (`uuid`)'),
          { code: 'P2002' },
        );
        throw erro;
      }
      const agora = new Date();
      const row: SubmissionRow = {
        id: seq++,
        uuid: data.uuid,
        nunota: null,
        revisao: 0,
        created_at: agora,
        updated_at: agora,
      };
      porUuid.set(data.uuid, row);
      return { ...row };
    }),
    findUnique: jest.fn(async ({ where }: { where: { uuid: string } }) => {
      const row = porUuid.get(where.uuid);
      return row ? { ...row } : null;
    }),
    update: jest.fn(
      async ({
        where,
        data,
      }: {
        where: { uuid: string };
        data: Partial<SubmissionRow>;
      }) => {
        const row = porUuid.get(where.uuid);
        if (!row) throw new Error(`order_submissions não encontrada: ${where.uuid}`);
        Object.assign(row, data);
        return { ...row };
      },
    ),
    deleteMany: jest.fn(
      async ({ where }: { where: { uuid?: string; nunota?: number | null } }) => {
        let count = 0;
        for (const [k, row] of porUuid.entries()) {
          if (where.uuid !== undefined && row.uuid !== where.uuid) continue;
          if (where.nunota !== undefined && row.nunota !== where.nunota) continue;
          porUuid.delete(k);
          count++;
        }
        return { count };
      },
    ),
  };
}

function payloadBase(overrides: Record<string, unknown> = {}) {
  return {
    uuid: '550e8400-e29b-41d4-a716-446655440000',
    revisao: 1,
    codparc: 170869,
    codvend: 251,
    codemp: 1,
    codtipvenda: 60,
    itens: [{ codprod: 142469, quantidade: 2 }],
    ...overrides,
  };
}

describe('POST /orders — uuid obrigatório, idempotência e rate limit (B2B-14)', () => {
  let app: INestApplication;
  let orderService: OrderService;

  const submissions = criarTabelaSubmissions();
  const pedidosNoErp = new Map<number, Pedido>();
  let proximoNunota = 4006000;
  let proximoIncluirNotaHook: (() => Promise<void>) | null = null;

  const usuarios: Record<
    string,
    { id: bigint; codparc: number; codvend: number; permissoes: string[] }
  > = {
    [TOKEN_CLIENTE_A]: {
      id: 101n,
      codparc: 170869,
      codvend: 251,
      permissoes: [PERMISSOES.PEDIDOS_CRIAR, PERMISSOES.PEDIDOS_VER],
    },
    [TOKEN_CLIENTE_B]: {
      id: 102n,
      codparc: 170870,
      codvend: 251,
      permissoes: [PERMISSOES.PEDIDOS_CRIAR, PERMISSOES.PEDIDOS_VER],
    },
    [TOKEN_CLIENTE_RATE_LIMIT]: {
      id: 103n,
      codparc: 170871,
      codvend: 251,
      permissoes: [PERMISSOES.PEDIDOS_CRIAR, PERMISSOES.PEDIDOS_VER],
    },
  };

  const prisma = {
    order_submissions: submissions,
    mercadopago_orders: {
      findUnique: jest.fn(async () => null),
      upsert: jest.fn(async () => ({})),
    },
    mercadopago_payments: {
      findFirst: jest.fn(async () => null),
    },
    users: {
      findUnique: jest.fn(async ({ where }: { where: { id: bigint } }) => {
        const u = Object.values(usuarios).find((x) => x.id === where.id);
        if (!u) return null;
        return {
          id: u.id,
          name: `Cliente ${u.codparc}`,
          email: `cliente-${u.codparc}@exemplo.com`,
          role: 'empresa',
          released: true,
          permissions: u.permissoes.map((permission) => ({ permission })),
          user_integrations: [
            { type: 'company', seller_code: u.codvend, erp_sync_id: String(u.codparc) },
          ],
        };
      }),
    },
  };

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      const u = usuarios[token];
      return u ? { sid: `sid-${token}`, userId: u.id, codvend: u.codvend } : null;
    }),
  };

  const sankhya = {
    usuario: 'TECNICO',
    invoke: jest.fn(async () => ({})),
    saveRecord: jest.fn(async (_entidade: string, campos: Record<string, any>, pk: { NUNOTA?: number }) => {
      if (pk?.NUNOTA && pedidosNoErp.has(pk.NUNOTA)) {
        const pedido = pedidosNoErp.get(pk.NUNOTA)!;
        if ('AD_OFFLINE' in campos) pedido.ad_offline = String(campos.AD_OFFLINE);
      }
      return {};
    }),
    invokeCom: jest.fn(async (servico: string, body: any) => {
      if (servico === 'CACSP.incluirNota') {
        if (proximoIncluirNotaHook) {
          const hook = proximoIncluirNotaHook;
          proximoIncluirNotaHook = null;
          await hook();
        }
        const nunota = ++proximoNunota;
        const cab = body.nota.cabecalho;
        pedidosNoErp.set(nunota, {
          nunota,
          numnota: 0,
          dtneg: '2026-12-02',
          codparc: Number(cab.CODPARC.$),
          nomeparc: `CLIENTE ${cab.CODPARC.$}`,
          vlrnota: 486.07,
          statusnota: 'A',
          pendente: 'S',
          codtipoper: Number(cab.CODTIPOPER.$),
          codemp: Number(cab.CODEMP.$),
          codvend: Number(cab.CODVEND.$),
          ad_offline: 'S',
          qtd_itens: 1,
        });
        return { pk: { NUNOTA: { $: String(nunota) } } };
      }
      return {};
    }),
  };

  const repo = {
    findTopVigente: jest.fn(async () => ({ dhalter: '26/01/2023 10:38:30' })),
    findUnidadesVenda: jest.fn(async ({ codprods }: { codprods: number[] }) =>
      codprods.map((codprod) => ({
        codprod,
        codvol: 'PC',
        padrao: 'S',
        fator: 1,
        divide: 'M',
      })),
    ),
    findDadosItem: jest.fn(async () => ({
      codlocal: 101,
      codvol: 'PC',
      bloqueados: 0,
      saldo_bloqueado: 0,
      saldo_livre: 50,
    })),
    findAgoraDoBanco: jest.fn(async () => '2026-12-02 16:00:00'),
    findTransporteByNunota: jest.fn(async () => ({
      codparctransp: 283,
      redespacho: 283,
      cidade: 100,
      cidade_parceiro: 100,
    })),
    findTranspSocial: jest.fn(async () => 283),
    findFretePedido: jest.fn(async () => null),
    findPedidoByNunota: jest.fn(async (nunota: number) => pedidosNoErp.get(nunota) ?? null),
    findItensByNunota: jest.fn(async () => [
      {
        sequencia: 1,
        codprod: 142469,
        descrprod: 'PECA TESTE',
        referencia: 'REF-1',
        qtdneg: 2,
        vlrunit: 243.035,
        vlrtot: 486.07,
        vlrdesc: 0,
        percdesc: 0,
        precobase: 243.035,
        codvol: 'PC',
        fator: 1,
      },
    ]),
    findPedidosByCustomer: jest.fn(async (codparc: number) =>
      [...pedidosNoErp.values()].filter((p) => Number(p.codparc) === Number(codparc)),
    ),
    findPedidosBySeller: jest.fn(async (codvend: number) =>
      [...pedidosNoErp.values()].filter((p) => Number(p.codvend) === Number(codvend)),
    ),
    findRascunhos: jest.fn(async () => []),
  };

  const settings = {
    codtipvendasMercadoPagoConfigurados: jest.fn(async () => new Set<number>()),
    codtipvendaMercadoPago: jest.fn(async () => null),
    credenciaisMercadoPago: jest.fn(async () => ({
      ativo: false,
      modo: 'teste',
      cnpj_teste: null,
      meios_disponiveis: { cartao: false, pix: false, boleto: false },
    })),
  };

  const exigirDonoPedido = jest.fn(async (usuario: any, nunota: number) => {
    const pedido = pedidosNoErp.get(nunota);
    if (!pedido || Number(pedido.codparc) !== Number(usuario.codparc)) {
      throw new ForbiddenException('Este pedido não é seu.');
    }
  });

  const acesso = {
    backOffice: jest.fn(() => false),
    cliente: jest.fn(async (usuario: any, enviado?: number) => usuario.codparc ?? enviado),
    vendedor: jest.fn((usuario: any) => usuario.codvendSessao),
    origemPedido: jest.fn((usuario: any) => usuario.origemPedido),
    exigirPodeAjustarPreco: jest.fn(),
    vendedorDoPedido: jest.fn((usuario: any) => usuario.codvendSessao),
    exigirEmpresaComCnpj: jest.fn(),
    exigirPedido: exigirDonoPedido,
    exigirPedidoEscrita: exigirDonoPedido,
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    // Limite folgado para os testes de validação/idempotência; o bloco de rate
    // limit sobrescreve explicitamente para testar o corte 429.
    process.env.ORDER_CREATE_THROTTLE_LIMIT = '100';
    process.env.ORDER_CREATE_THROTTLE_TTL_MS = '60000';

    const modulo = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'default', limit: 12_000, ttl: 60_000 }]),
      ],
      controllers: [OrderController],
      providers: [
        OrderService,
        OrderCreateThrottlerGuard,
        { provide: SankhyaRepository, useValue: repo },
        { provide: SankhyaService, useValue: sankhya },
        { provide: SettingsService, useValue: settings },
        { provide: PrismaService, useValue: prisma },
        { provide: TokenService, useValue: tokens },
        { provide: AcessoService, useValue: acesso },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    orderService = modulo.get(OrderService);
    app = modulo.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
        exceptionFactory: (validationErrors) => {
          const formatted: Record<string, string[]> = {};
          for (const err of validationErrors) {
            const constraints = err.constraints ? Object.values(err.constraints) : [];
            if (constraints.length > 0) {
              formatted[err.property] = constraints;
            } else if (!(err.property in formatted)) {
              formatted[err.property] = ['Parâmetro inválido.'];
            }
          }
          return new BadRequestException(formatted);
        },
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    delete process.env.ORDER_CREATE_THROTTLE_LIMIT;
    delete process.env.ORDER_CREATE_THROTTLE_TTL_MS;
    await app.close();
  });

  beforeEach(() => {
    submissions.reset();
    pedidosNoErp.clear();
    proximoNunota = 4006000;
    proximoIncluirNotaHook = null;
    jest.clearAllMocks();
    process.env.ORDER_CREATE_THROTTLE_LIMIT = '100';
    process.env.ORDER_CREATE_THROTTLE_TTL_MS = '60000';
  });

  const postOrder = (body: Record<string, unknown>, token = TOKEN_CLIENTE_A) =>
    request(app.getHttpServer())
      .post('/orders')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  const getOrders = (token = TOKEN_CLIENTE_A) =>
    request(app.getHttpServer())
      .get('/orders')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${token}`);

  describe('Critérios 1 e 2 — validação obrigatória e formatos aceitos de uuid', () => {
    it('recusa POST /orders sem uuid com 4xx (412) sem criar nota no ERP', async () => {
      const corpo = payloadBase();
      delete (corpo as any).uuid;

      const res = await postOrder(corpo).expect(412);

      expect(res.body.status).toBe('precondition_failed');
      expect(res.body.error?.uuid).toBeDefined();
      expect(sankhya.invokeCom).not.toHaveBeenCalled();
      expect(pedidosNoErp.size).toBe(0);
    });

    it.each([
      ['vazio', ''],
      ['espaços', '   '],
      ['nulo', null],
      ['lixo simples', 'nao-eh-uuid'],
      ['só números', '123456789012'],
      ['UUID nil (versão 0)', '00000000-0000-0000-0000-000000000000'],
      ['UUID versão inválida (0)', '550e8400-e29b-01d4-a716-446655440000'],
      ['UUID variante inválida (0)', '550e8400-e29b-41d4-0716-446655440000'],
      ['UUID com espaço nas pontas', ' 550e8400-e29b-41d4-a716-446655440000 '],
      ['UUID com quebra de linha', '550e8400-e29b-41d4-a716-446655440000\n'],
      ['legado curto (<10 hex antes)', '123456789-0123456789abcdef'],
      ['legado longo (>20 hex antes)', '0123456789abcdef01234-0123456789abcdef'],
      ['legado com 15 hex depois', '191c4a8b3f2-0123456789abcde'],
      ['legado com 17 hex depois', '191c4a8b3f2-0123456789abcdef0'],
      ['legado com caractere não-hex', '191c4a8b3fg-0123456789abcdef'],
    ])('recusa uuid inválido (%s: %p) com 4xx (412) sem criar nota no ERP', async (_desc, uuid) => {
      const res = await postOrder(payloadBase({ uuid })).expect(412);

      expect(res.body.status).toBe('precondition_failed');
      expect(res.body.error?.uuid).toBeDefined();
      expect(sankhya.invokeCom).not.toHaveBeenCalled();
      expect(pedidosNoErp.size).toBe(0);
    });

    it('recusa chamada direta ao OrderService.create sem uuid (defesa em profundidade)', async () => {
      const dtoSemUuid = payloadBase() as unknown as CreateOrderDto;
      delete (dtoSemUuid as any).uuid;

      await expect(
        orderService.create(dtoSemUuid, async () => undefined),
      ).rejects.toThrow(BadRequestException);
      expect(sankhya.invokeCom).not.toHaveBeenCalled();
    });

    it.each([
      ['UUID v4 minúsculo', '550e8400-e29b-41d4-a716-446655440000'],
      ['UUID v4 maiúsculo', '550E8400-E29B-41D4-A716-446655440000'],
      ['legado Flutter 11+16', '191c4a8b3f2-0123456789abcdef'],
      ['legado Flutter limite inferior 10+16', '0123456789-0123456789abcdef'],
      ['legado Flutter limite superior 20+16', '0123456789abcdef0123-0123456789abcdef'],
      ['legado Flutter maiúsculo', '191C4A8B3F2-0123456789ABCDEF'],
    ])('aceita %s (%p) e cria o pedido no ERP', async (_desc, uuid) => {
      const res = await postOrder(payloadBase({ uuid })).expect(200);

      expect(res.body.nunota).toBe(4006001);
      expect(res.body.duplicado).toBe(false);
      expect(res.body.rascunho).toBe(true);
      expect(res.body.pendente).toBe(true);
      expect(sankhya.invokeCom).toHaveBeenCalledTimes(1);
    });
  });

  describe('Critérios 3 e 5 — idempotência com mesmo uuid + mesma revisao', () => {
    it('duas chamadas com mesmo UUID v4 e mesma revisão devolvem o mesmo nunota com duplicado:true e 1 pedido em GET /orders', async () => {
      const uuid = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';

      const primeira = await postOrder(payloadBase({ uuid, revisao: 1 })).expect(200);
      const segunda = await postOrder(payloadBase({ uuid, revisao: 1 })).expect(200);

      expect(primeira.body.nunota).toBe(4006001);
      expect(primeira.body.duplicado).toBe(false);

      expect(segunda.body.nunota).toBe(primeira.body.nunota);
      expect(segunda.body.duplicado).toBe(true);
      expect(sankhya.invokeCom).toHaveBeenCalledTimes(1);
      expect(submissions.size()).toBe(1);

      const listagem = await getOrders().expect(200);
      expect(listagem.body).toHaveLength(1);
      expect(listagem.body[0].nunota).toBe(primeira.body.nunota);
    });

    it('idempotência funciona com formato legado Flutter e é case-insensitive', async () => {
      const primeira = await postOrder(
        payloadBase({ uuid: '191c4a8b3f2-0123456789abcdef', revisao: 1 }),
      ).expect(200);

      const segunda = await postOrder(
        payloadBase({ uuid: '191C4A8B3F2-0123456789ABCDEF', revisao: 1 }),
      ).expect(200);

      expect(segunda.body.nunota).toBe(primeira.body.nunota);
      expect(segunda.body.duplicado).toBe(true);
      expect(sankhya.invokeCom).toHaveBeenCalledTimes(1);
    });

    it('não permite que outro usuário consulte ou reutilize o pedido de um uuid alheio (403)', async () => {
      const uuid = '6ba7b810-9dad-41d1-80b4-00c04fd430c8';

      await postOrder(payloadBase({ uuid, revisao: 1 }), TOKEN_CLIENTE_A).expect(200);
      await postOrder(payloadBase({ uuid, revisao: 1 }), TOKEN_CLIENTE_B).expect(403);

      expect(sankhya.invokeCom).toHaveBeenCalledTimes(1);
    });
  });

  describe('Critério 4 — concorrência simultânea com o mesmo uuid', () => {
    it('duas chamadas simultâneas com o mesmo uuid criam apenas 1 pedido (uma 200 e outra 409)', async () => {
      const uuid = '11111111-2222-4333-8444-555555555555';
      let liberarErp!: () => void;
      let erpIniciado!: () => void;
      const esperaInicioErp = new Promise<void>((resolve) => {
        erpIniciado = resolve;
      });
      const esperaLiberacao = new Promise<void>((resolve) => {
        liberarErp = resolve;
      });

      proximoIncluirNotaHook = async () => {
        erpIniciado();
        await esperaLiberacao;
      };

      // Supertest só dispara a requisição HTTP quando `.then()` é invocado.
      const req1Promise = postOrder(payloadBase({ uuid, revisao: 1 })).then(
        (res) => res,
      );
      await esperaInicioErp;

      // Segunda chamada entra enquanto a primeira ainda aguarda o ERP.
      const req2 = await postOrder(payloadBase({ uuid, revisao: 1 }));
      expect(req2.status).toBe(409);

      liberarErp();
      const req1 = await req1Promise;

      expect(req1.status).toBe(200);
      expect(req1.body.nunota).toBe(4006001);
      expect(req1.body.duplicado).toBe(false);
      expect(sankhya.invokeCom).toHaveBeenCalledTimes(1);
      expect(pedidosNoErp.size).toBe(1);

      // Depois que a primeira termina, reenvio devolve o mesmo nunota com duplicado:true.
      const req3 = await postOrder(payloadBase({ uuid, revisao: 1 })).expect(200);
      expect(req3.body.nunota).toBe(4006001);
      expect(req3.body.duplicado).toBe(true);
      expect(sankhya.invokeCom).toHaveBeenCalledTimes(1);
    });

    it('duas chamadas disparadas juntas via Promise.all criam no máximo 1 pedido (200 + 409 ou mesmo nunota)', async () => {
      const uuid = '33333333-4444-4555-8666-777777777777';

      const [r1, r2] = await Promise.all([
        postOrder(payloadBase({ uuid, revisao: 1 })),
        postOrder(payloadBase({ uuid, revisao: 1 })),
      ]);

      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      expect([
        [200, 409],
        [200, 200],
      ]).toContainEqual(statuses);
      if (r1.status === 200 && r2.status === 200) {
        expect(r1.body.nunota).toBe(r2.body.nunota);
        expect([r1.body.duplicado, r2.body.duplicado].sort()).toEqual([false, true]);
      }
      expect(sankhya.invokeCom).toHaveBeenCalledTimes(1);
      expect(pedidosNoErp.size).toBe(1);
    });

    it('solta a reserva do uuid se o ERP falhar, permitindo reenvio posterior', async () => {
      const uuid = '22222222-3333-4444-8555-666666666666';
      proximoIncluirNotaHook = async () => {
        throw new BadRequestException('Cliente sem conta de cobrança.');
      };

      await postOrder(payloadBase({ uuid, revisao: 1 })).expect(400);
      expect(submissions.size()).toBe(0);

      const retentativa = await postOrder(payloadBase({ uuid, revisao: 1 })).expect(200);
      expect(retentativa.body.nunota).toBe(4006001);
      expect(retentativa.body.duplicado).toBe(false);
    });
  });

  describe('Critério 6 — rate limit por usuário/janela em POST /orders', () => {
    it('retorna 429 ao exceder o limite por usuário sem criar novo pedido e sem bloquear outro usuário', async () => {
      process.env.ORDER_CREATE_THROTTLE_LIMIT = '3';
      process.env.ORDER_CREATE_THROTTLE_TTL_MS = '60000';

      const uuids = [
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
      ];

      await postOrder(payloadBase({ uuid: uuids[0] }), TOKEN_CLIENTE_RATE_LIMIT).expect(200);
      await postOrder(payloadBase({ uuid: uuids[1] }), TOKEN_CLIENTE_RATE_LIMIT).expect(200);
      await postOrder(payloadBase({ uuid: uuids[2] }), TOKEN_CLIENTE_RATE_LIMIT).expect(200);

      // 4ª chamada do mesmo usuário dentro da janela → 429 e nada gravado no ERP.
      const bloqueada = await postOrder(
        payloadBase({ uuid: uuids[3] }),
        TOKEN_CLIENTE_RATE_LIMIT,
      ).expect(429);

      expect(bloqueada.headers['retry-after']).toBeDefined();
      expect(sankhya.invokeCom).toHaveBeenCalledTimes(3);
      expect(pedidosNoErp.size).toBe(3);

      // Outro usuário (mesmo IP) não é afetado pelo limite do primeiro usuário.
      const outroUsuario = await postOrder(
        payloadBase({ uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1' }),
        TOKEN_CLIENTE_B,
      ).expect(200);

      expect(outroUsuario.body.nunota).toBe(4006004);
      expect(sankhya.invokeCom).toHaveBeenCalledTimes(4);
    });

    it('usa defaults conservadores quando env vars não estão definidas ou são inválidas', () => {
      expect(lerInteiroPositivoEnv(undefined, 10)).toBe(10);
      expect(lerInteiroPositivoEnv('', 10)).toBe(10);
      expect(lerInteiroPositivoEnv('0', 10)).toBe(10);
      expect(lerInteiroPositivoEnv('-5', 10)).toBe(10);
      expect(lerInteiroPositivoEnv('abc', 10)).toBe(10);
      expect(lerInteiroPositivoEnv('25.9', 10)).toBe(25);

      delete process.env.ORDER_CREATE_THROTTLE_LIMIT;
      delete process.env.ORDER_CREATE_THROTTLE_TTL_MS;
      expect(lerLimiteCriacaoPedido()).toBe(DEFAULT_ORDER_CREATE_THROTTLE_LIMIT);
      expect(lerJanelaCriacaoPedidoMs()).toBe(DEFAULT_ORDER_CREATE_THROTTLE_TTL_MS);
    });
  });
});
