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
import { PedidoErpService } from './pedido-erp.service';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
import { GatewayError } from '../erp-gateway/gateway.client';
import { SettingsService } from '../settings/settings.service';
import { NegotiationService } from '../negotiation/negotiation.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { AcessoService } from '../../common/auth/acesso.service';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { PERMISSOES } from '../admin/permissions.catalog';
import { criarTabelaEnvios, fakeEntrega, FakePedidoErp } from './testing/fake-pedido-erp';

const API_KEY = 'chave-de-teste-orders';
const TOKEN_CLIENTE_A = 'token-cliente-a';
const TOKEN_CLIENTE_B = 'token-cliente-b';
const TOKEN_CLIENTE_RATE_LIMIT = 'token-cliente-rate-limit';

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

  /** `order_submissions` com a UNIQUE(uuid) (004_create_order_submissions.sql). */
  const submissions = criarTabelaEnvios();
  const erp = new FakePedidoErp();

  /** Negociações do ERP e GRUPOAUTOR dos parceiros (TGFTPV e TGFPAR). */
  const tpv = (codtipvenda: number, grupoautor: string | null) => ({
    codtipvenda,
    descricao: `TPV ${codtipvenda}`,
    taxajuro: 0,
    tiptaxa: null,
    tipjuro: null,
    grupoautor,
    descmax: null,
    vendamax: null,
  });
  const comercial = { negociacoesVigentes: jest.fn(async () => [tpv(60, null), tpv(42, 'V'), tpv(563, 'U')]) };
  const gruposParceiro = new Map<number, string | null>([[170869, 'VC']]);
  const lrParceiro = {
    primeiro: jest.fn(async (c: { parametros: { valor: number }[] }) => ({
      CODPARC: String(c.parametros[0].valor),
      GRUPOAUTOR: gruposParceiro.get(Number(c.parametros[0].valor)) ?? null,
    })),
  };
  const negociacoes = new NegotiationService(comercial as any, lrParceiro as any);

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
    erp_estoque: {
      findMany: jest.fn(async () => [] as unknown[]),
    },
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
    const pedido = await erp.cabecalho(nunota);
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
        { provide: PedidoErpService, useValue: erp },
        { provide: ClientesEntregaService, useValue: fakeEntrega() },
        { provide: SettingsService, useValue: settings },
        { provide: NegotiationService, useValue: negociacoes },
        { provide: PrismaService, useValue: prisma },
        { provide: TokenService, useValue: tokens },
        { provide: AcessoService, useValue: acesso },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    orderService = modulo.get(OrderService);
    // A recuperação depois do timeout espera 10 s entre as buscas.
    orderService.dormir = async () => undefined;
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
    erp.reset();
    erp.proximoNunota = 4006000;
    erp.produto(142469, { codvol: 'PC', preco: 243.035, descrprod: 'PECA TESTE' });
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

  const confirmar = (nunota: number, token = TOKEN_CLIENTE_A) =>
    request(app.getHttpServer())
      .post(`/orders/${nunota}/confirmar`)
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${token}`);

  const getOrder = (nunota: number, token = TOKEN_CLIENTE_A) =>
    request(app.getHttpServer())
      .get(`/orders/${nunota}`)
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${token}`);

  describe('Critérios 1 e 2 — validação obrigatória e formatos aceitos de uuid', () => {
    it('recusa POST /orders sem uuid com 4xx (412) sem criar nota no ERP', async () => {
      const corpo = payloadBase();
      delete (corpo as any).uuid;

      const res = await postOrder(corpo).expect(412);

      expect(res.body.status).toBe('precondition_failed');
      expect(res.body.error?.uuid).toBeDefined();
      expect(erp.escritas).toBe(0);
      expect(erp.pedidos.size).toBe(0);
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
      expect(erp.escritas).toBe(0);
      expect(erp.pedidos.size).toBe(0);
    });

    it('recusa chamada direta ao OrderService.create sem uuid (defesa em profundidade)', async () => {
      const dtoSemUuid = payloadBase() as unknown as CreateOrderDto;
      delete (dtoSemUuid as any).uuid;

      await expect(
        orderService.create(dtoSemUuid, async () => undefined),
      ).rejects.toThrow(BadRequestException);
      expect(erp.escritas).toBe(0);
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
      expect(erp.chamadas.incluir).toHaveLength(1);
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
      expect(erp.chamadas.incluir).toHaveLength(1);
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
      expect(erp.chamadas.incluir).toHaveLength(1);
    });

    it('não permite que outro usuário consulte ou reutilize o pedido de um uuid alheio (403)', async () => {
      const uuid = '6ba7b810-9dad-41d1-80b4-00c04fd430c8';

      await postOrder(payloadBase({ uuid, revisao: 1 }), TOKEN_CLIENTE_A).expect(200);
      await postOrder(payloadBase({ uuid, revisao: 1 }), TOKEN_CLIENTE_B).expect(403);

      expect(erp.chamadas.incluir).toHaveLength(1);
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

      erp.antesDeIncluir = async () => {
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
      expect(erp.chamadas.incluir).toHaveLength(1);
      expect(erp.pedidos.size).toBe(1);

      // Depois que a primeira termina, reenvio devolve o mesmo nunota com duplicado:true.
      const req3 = await postOrder(payloadBase({ uuid, revisao: 1 })).expect(200);
      expect(req3.body.nunota).toBe(4006001);
      expect(req3.body.duplicado).toBe(true);
      expect(erp.chamadas.incluir).toHaveLength(1);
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
      expect(erp.chamadas.incluir).toHaveLength(1);
      expect(erp.pedidos.size).toBe(1);
    });

    it('solta a reserva do uuid se o ERP falhar, permitindo reenvio posterior', async () => {
      const uuid = '22222222-3333-4444-8555-666666666666';
      erp.antesDeIncluir = async () => {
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
      expect(erp.chamadas.incluir).toHaveLength(3);
      expect(erp.pedidos.size).toBe(3);

      // Outro usuário (mesmo IP) não é afetado pelo limite do primeiro usuário.
      const outroUsuario = await postOrder(
        payloadBase({ uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1' }),
        TOKEN_CLIENTE_B,
      ).expect(200);

      expect(outroUsuario.body.nunota).toBe(4006004);
      expect(erp.chamadas.incluir).toHaveLength(4);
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

  describe('#14 — pedido pela API Gateway (revisão, preço ajustado, unidade, simulador, timeout)', () => {
    const UUID = '0b0e3a52-8c1f-4d8e-9b55-2f6a7c1d9e01';

    it('negociação de grupo de autorização que o cliente não tem: 400 antes de chamar o ERP', async () => {
      // 170869 tem "VC"; a 563 é do grupo "U" (o ERP recusaria com CORE_E01861).
      const res = await postOrder(payloadBase({ uuid: UUID, codtipvenda: 563 })).expect(400);
      expect(res.body.error).toMatch(/Negociação 563 não autorizada para este cliente/);
      expect(lrParceiro.primeiro).toHaveBeenCalledWith(
        expect.objectContaining({ entidade: 'Parceiro', parametros: [{ valor: 170869, tipo: 'I' }] }),
      );
      expect(erp.escritas).toBe(0);
      expect(erp.chamadas.incluir).toHaveLength(0);
      expect(submissions.porNunota(4006001)).toBeUndefined();
    });

    it('negociação do grupo "V" contido em "VC" e negociação sem grupo passam', async () => {
      await postOrder(payloadBase({ uuid: UUID, codtipvenda: 42 })).expect(200);
      await postOrder(
        payloadBase({ uuid: '0b0e3a52-8c1f-4d8e-9b55-2f6a7c1d9e02', codtipvenda: 60 }),
      ).expect(200);
      expect(erp.chamadas.incluir).toHaveLength(2);
    });

    it('revisão maior altera o MESMO pedido no ERP (PUT) enquanto ele é editável', async () => {
      const r1 = await postOrder(payloadBase({ uuid: UUID, revisao: 1 })).expect(200);
      expect(r1.body.nunota).toBe(4006001);
      expect(r1.body.rascunho).toBe(true);

      const r2 = await postOrder(
        payloadBase({ uuid: UUID, revisao: 2, itens: [{ codprod: 142469, quantidade: 5 }] }),
      ).expect(200);

      expect(r2.body.nunota).toBe(4006001);
      expect(r2.body.duplicado).toBe(false);
      expect(r2.body.revisao).toBe(2);
      expect(r2.body.itens).toHaveLength(1);
      expect(r2.body.itens[0].quantidade).toBe(5);
      expect(erp.chamadas.incluir).toHaveLength(1);
      expect(erp.chamadas.alterar).toHaveLength(1);
      expect(erp.chamadas.alterar[0].nunota).toBe(4006001);
      expect(erp.chamadas.alterar[0].corpo.itens[0]).toMatchObject({
        codprod: 142469,
        quantidade: 5,
        codlocal: 101,
      });
      expect(erp.pedidos.size).toBe(1);
      expect(submissions.porNunota(4006001)).toMatchObject({ revisao: 2, enviado_em: null });

      // Revisão menor ou igual depois disso só devolve o que existe.
      const r3 = await postOrder(payloadBase({ uuid: UUID, revisao: 1 })).expect(200);
      expect(r3.body).toMatchObject({ nunota: 4006001, duplicado: true, revisao: 2 });
      expect(erp.escritas).toBe(2);
    });

    it('sem local no ERP, usa o local com mais saldo no espelho da empresa', async () => {
      erp.localPadrao = null as unknown as number;
      prisma.erp_estoque.findMany.mockResolvedValueOnce([
        { codprod: 142469, codlocal: 101, estoque: 10, reservado: 8 },
        { codprod: 142469, codlocal: 205, estoque: 50, reservado: 0 },
      ]);
      await postOrder(payloadBase({ uuid: UUID, revisao: 1 })).expect(200);
      expect(prisma.erp_estoque.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ codprod: { in: [142469] } }),
        }),
      );
      expect(erp.chamadas.incluir[0].itens[0]).toMatchObject({ codlocal: 205 });
    });

    it('sem local no ERP nem no espelho, recusa dizendo o produto', async () => {
      erp.localPadrao = null as unknown as number;
      const r = await postOrder(payloadBase({ uuid: UUID, revisao: 1 })).expect(400);
      expect(JSON.stringify(r.body)).toContain('local de estoque do produto 142469');
      expect(erp.chamadas.incluir).toHaveLength(0);
    });

    it('confirmar não chama o ERP e marca enviado_em; depois disso a revisão maior cria OUTRO pedido', async () => {
      await postOrder(payloadBase({ uuid: UUID, revisao: 1 })).expect(200);
      const escritasAntes = erp.escritas;

      const conf = await confirmar(4006001).expect(200);
      expect(conf.body).toMatchObject({ nunota: 4006001, pix: null, rascunho: false });
      expect(erp.escritas).toBe(escritasAntes);
      expect(submissions.porNunota(4006001)!.enviado_em).toBeInstanceOf(Date);
      // Segue "a confirmar" no ERP: quem confirma é a empresa.
      expect(erp.pedidos.get(4006001)!.cab.statusnota).toBe('A');

      // Já enviado: não confirma de novo.
      const deNovo = await confirmar(4006001).expect(400);
      expect(deNovo.body.error).toContain('já foi enviado');

      const r2 = await postOrder(
        payloadBase({ uuid: UUID, revisao: 2, itens: [{ codprod: 142469, quantidade: 3 }] }),
      ).expect(200);
      expect(r2.body.nunota).toBe(4006002);
      expect(r2.body.duplicado).toBe(false);
      expect(r2.body.rascunho).toBe(true);
      expect(erp.chamadas.alterar).toHaveLength(0);
      expect(erp.chamadas.incluir).toHaveLength(2);
      // O pedido enviado fica como estava.
      expect(erp.pedidos.get(4006001)!.itens[0].qtdneg).toBe(2);
    });

    it('pedido confirmado pela empresa no ERP (STATUSNOTA L) também não é alterado: a revisão maior cria outro', async () => {
      await postOrder(payloadBase({ uuid: UUID, revisao: 1 })).expect(200);
      erp.confirmarNaEmpresa(4006001);

      const r2 = await postOrder(payloadBase({ uuid: UUID, revisao: 2 })).expect(200);
      expect(r2.body.nunota).toBe(4006002);
      expect(erp.chamadas.alterar).toHaveLength(0);
      expect(erp.chamadas.incluir).toHaveLength(2);
    });

    const dtoVendedor = (itens: CreateOrderDto['itens'], uuid = UUID) =>
      ({
        ...payloadBase({ uuid, revisao: 1 }),
        origem: 'vendedor',
        itens,
      }) as unknown as CreateOrderDto;

    it('preço ajustado ACIMA do preço do ERP sobe o valor unitário, sem desconto nem aviso', async () => {
      erp.produto(7001, { preco: 100 });

      const res: any = await orderService.create(
        dtoVendedor([{ codprod: 7001, quantidade: 2, preco_ajustado: 120 }]),
        async () => undefined,
      );

      expect(erp.chamadas.incluir[0].itens[0]).toMatchObject({
        codprod: 7001,
        valor_unitario: 120,
        valor_desconto: 0,
      });
      // O simulador recebe o preço final por unidade padrão.
      expect(erp.chamadas.simular[0]).toMatchObject({ codprod: 7001, qtdneg: 2, vlrunit: 120 });
      expect(res.avisos).toEqual([]);
      expect(res.itens[0]).toMatchObject({ quantidade: 2, valor_unitario: 120, valor_total: 240 });
    });

    it('preço ajustado ABAIXO do preço do ERP vira valor_desconto no item e aviso para a empresa conferir', async () => {
      erp.produto(7001, { preco: 100 });

      const res: any = await orderService.create(
        dtoVendedor([{ codprod: 7001, quantidade: 3, preco_ajustado: 75 }]),
        async () => undefined,
      );

      expect(erp.chamadas.incluir[0].itens[0]).toMatchObject({
        codprod: 7001,
        valor_unitario: 100,
        valor_desconto: 75,
      });
      expect(erp.chamadas.simular[0]).toMatchObject({ qtdneg: 3, vlrunit: 75 });
      expect(res.avisos).toEqual([
        'Desconto de 25% no produto 7001: a empresa confere na confirmação.',
      ]);
      expect(res.itens[0]).toMatchObject({
        quantidade: 3,
        preco_base: 100,
        valor_unitario: 75,
        valor_total: 225,
      });
    });

    it('retirar no local (-1): sem transportadora nem frete, CIF_FOB D e aviso na observação', async () => {
      await postOrder(payloadBase({ uuid: UUID, codparctransp: -1, vlrfrete: 30 })).expect(200);
      expect(erp.chamadas.incluir[0]).toMatchObject({ cif_fob: 'D', vlrfrete: null, codparctransp: null });
      expect(erp.chamadas.incluir[0].observacao).toContain('Retirar no local');
    });

    it('frete a combinar (-2): sem transportadora nem valor, aviso na observação; 0 e -3 são recusados (412, validação)', async () => {
      await postOrder(payloadBase({ uuid: UUID, codparctransp: -2 })).expect(200);
      expect(erp.chamadas.incluir[0]).toMatchObject({ cif_fob: null, vlrfrete: null, codparctransp: null });
      expect(erp.chamadas.incluir[0].observacao).toContain('Frete a combinar');

      await postOrder(payloadBase({ uuid: '0b0e3a52-8c1f-4d8e-9b55-2f6a7c1d9e09', codparctransp: 0 })).expect(412);
      await postOrder(payloadBase({ uuid: '0b0e3a52-8c1f-4d8e-9b55-2f6a7c1d9e08', codparctransp: -3 })).expect(412);
    });

    it('cliente (origem empresa) não ajusta preço: 403 sem gravar no ERP', async () => {
      await expect(
        orderService.create(
          {
            ...dtoVendedor([{ codprod: 142469, quantidade: 1, preco_ajustado: 1 }]),
            origem: 'empresa',
          } as CreateOrderDto,
          async () => undefined,
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(erp.escritas).toBe(0);
      expect(submissions.size()).toBe(0);
    });

    it('item em unidade alternativa (CX com fator 10) grava na CX e volta na CX no detalhe', async () => {
      erp.produto(7002, {
        codvol: 'PC',
        preco: 10,
        alternativas: [{ codvol: 'CX', fator: 10 }],
      });

      const res = await postOrder(
        payloadBase({ uuid: UUID, itens: [{ codprod: 7002, quantidade: 2, codvol: 'cx' }] }),
      ).expect(200);

      // Preço consultado na unidade escolhida.
      expect(erp.chamadas.precos[0].itens).toEqual([
        { codprod: 7002, codvol: 'CX', quantidade: 2 },
      ]);
      // Simulador na unidade padrão (20 PC a 10).
      expect(erp.chamadas.simular[0]).toMatchObject({ codprod: 7002, qtdneg: 20, vlrunit: 10 });
      expect(erp.chamadas.incluir[0].itens[0]).toMatchObject({
        codvol: 'CX',
        quantidade: 2,
        valor_unitario: 100,
      });
      // O ERP guarda QTDNEG na padrão...
      expect(erp.pedidos.get(res.body.nunota)!.itens[0]).toMatchObject({
        qtdneg: 20,
        codvol: 'CX',
        codvol_padrao: 'PC',
      });

      // ...e o detalhe devolve na unidade vendida.
      const det = await getOrder(res.body.nunota).expect(200);
      expect(det.body.itens[0]).toMatchObject({
        unidade: 'CX',
        quantidade: 2,
        valor_unitario: 100,
        preco_base: 100,
        valor_total: 200,
      });
    });

    it('unidade que o produto não vende é recusada com 400 antes do ERP', async () => {
      const res = await postOrder(
        payloadBase({ uuid: UUID, itens: [{ codprod: 142469, quantidade: 1, codvol: 'CX' }] }),
      ).expect(400);
      expect(res.body.error).toContain('Unidade CX não é vendida');
      expect(erp.escritas).toBe(0);
    });

    it('produto sem preço para o cliente é recusado com 400 sem gravar', async () => {
      erp.produto(7003, { preco: null });
      const res = await postOrder(
        payloadBase({ uuid: UUID, itens: [{ codprod: 7003, quantidade: 1 }] }),
      ).expect(400);
      expect(res.body.error).toContain('Produto 7003 sem preço');
      expect(erp.escritas).toBe(0);
      expect(submissions.size()).toBe(0);
    });

    it('recusa do simulador do ERP chega ao app como 400 com a mensagem do ERP e solta o uuid', async () => {
      erp.recusas.set(142469, 'Preço abaixo do custo do produto.');

      const res = await postOrder(payloadBase({ uuid: UUID })).expect(400);

      expect(res.body.error).toBe('Produto 142469: Preço abaixo do custo do produto.');
      expect(erp.escritas).toBe(0);
      expect(submissions.size()).toBe(0);

      // Corrigido no ERP, o reenvio do mesmo uuid grava.
      erp.recusas.clear();
      const ok = await postOrder(payloadBase({ uuid: UUID })).expect(200);
      expect(ok.body).toMatchObject({ nunota: 4006001, duplicado: false });
    });

    it('timeout do POST (GatewayError status 0) com pedido gravado: acha pelo recemGravado e não duplica', async () => {
      erp.timeoutAposGravar();

      const res = await postOrder(payloadBase({ uuid: UUID })).expect(200);

      expect(res.body).toMatchObject({ nunota: 4006001, duplicado: false });
      expect(erp.chamadas.recemGravado).toBeGreaterThanOrEqual(1);
      expect(erp.pedidos.size).toBe(1);
      expect(submissions.porNunota(4006001)).toBeDefined();

      // O reenvio do app (que não viu a resposta) não cria outro.
      const reenvio = await postOrder(payloadBase({ uuid: UUID })).expect(200);
      expect(reenvio.body).toMatchObject({ nunota: 4006001, duplicado: true });
      expect(erp.chamadas.incluir).toHaveLength(1);
      expect(erp.pedidos.size).toBe(1);
    });

    it('timeout do POST sem pedido no ERP: 504 depois das buscas e o uuid fica livre para reenviar', async () => {
      erp.falhar('incluir', new GatewayError(0, null, null, 'timeout'));

      await postOrder(payloadBase({ uuid: UUID })).expect(504);

      expect(erp.chamadas.recemGravado).toBe(6);
      expect(erp.pedidos.size).toBe(0);
      expect(submissions.size()).toBe(0);

      const reenvio = await postOrder(payloadBase({ uuid: UUID })).expect(200);
      expect(reenvio.body).toMatchObject({ nunota: 4006001, duplicado: false });
    });

    it('erro do ERP que não é timeout (GatewayError 500) não procura o pedido e solta o uuid', async () => {
      erp.falhar('incluir', new GatewayError(500, null, null, 'erro interno'));

      // O filtro responde 502 com texto fixo, sem o detalhe do ERP.
      const r = await postOrder(payloadBase({ uuid: UUID })).expect(502);
      expect(r.body.error).toBe('O ERP recusou ou falhou: tente de novo');

      expect(erp.chamadas.recemGravado).toBe(0);
      expect(submissions.size()).toBe(0);
    });
  });
});
