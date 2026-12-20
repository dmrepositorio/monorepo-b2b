import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { ApiKeyGuard } from '../guards/api-key.guard';
import { HttpExceptionFilter } from '../filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../interceptors/response-wrap.interceptor';
import { PrismaService } from '../../prisma/prisma.service';
import { PedidoErpService } from '../../modules/order/pedido-erp.service';
import { ClientesEntregaService } from '../../modules/erp-gateway/clientes-entrega.service';
import { ClientesErpService } from '../../modules/erp-gateway/clientes-erp.service';
import {
  criarTabelaEnvios,
  fakeClientesErp,
  fakeEntrega,
  FakePedidoErp,
} from '../../modules/order/testing/fake-pedido-erp';
import { OrderController } from '../../modules/order/order.controller';
import { OrderService } from '../../modules/order/order.service';
import { OrderCreateThrottlerGuard } from '../../modules/order/order-create-throttler.guard';
import { NegotiationController } from '../../modules/negotiation/negotiation.controller';
import { NegotiationService } from '../../modules/negotiation/negotiation.service';
import { CustomerController } from '../../modules/customer/customer.controller';
import { CustomerService } from '../../modules/customer/customer.service';
import { SettingsService } from '../../modules/settings/settings.service';
import { PERMISSOES } from '../../modules/admin/permissions.catalog';
import { TokenService } from './token.service';
import { SessionGuard } from './session.guard';
import { AcessoService } from './acesso.service';

const API_KEY = 'chave-teste-b2b22';

// Identidades estritamente fictícias para o teste dos 5 endpoints.
const TOKEN_EMPRESA = 'token-empresa-1001';
const TOKEN_VENDEDOR = 'token-vendedor-301';
const TOKEN_ADMIN = 'token-admin-1';

const CODPARC_EMPRESA = 1001;
const CODPARC_CARTEIRA = 2001;
const CODPARC_TERCEIRO = 9999;

const CODVEND_PROPRIO = 301;
const CODVEND_OUTRO = 777;

const NUNOTA_EMPRESA = 88001;
const NUNOTA_CARTEIRA = 88002;
const NUNOTA_TERCEIRO = 88099;

describe('Autorização server-side dos 5 endpoints do fluxo de vendedor (B2B-22)', () => {
  let app: INestApplication;

  const pedidosBanco: Record<
    number,
    { codvend: number; codparc: number; da_carteira: number }
  > = {
    [NUNOTA_EMPRESA]: { codvend: CODVEND_PROPRIO, codparc: CODPARC_EMPRESA, da_carteira: 1 },
    [NUNOTA_CARTEIRA]: { codvend: CODVEND_PROPRIO, codparc: CODPARC_CARTEIRA, da_carteira: 1 },
    [NUNOTA_TERCEIRO]: { codvend: CODVEND_OUTRO, codparc: CODPARC_TERCEIRO, da_carteira: 0 },
  };

  // Pedido pela API Gateway (#14): o ERP é o fake; "chamar o ERP" = incluir/alterar.
  const erp = new FakePedidoErp();
  const envios = criarTabelaEnvios();
  // Posse pela API Gateway: pedido lido do fake do ERP, carteira do vendedor 301.
  const clientesErp = fakeClientesErp({
    erp,
    carteira: new Map(
      Object.values(pedidosBanco)
        .filter((p) => p.da_carteira === 1)
        .map((p) => [p.codparc, CODVEND_PROPRIO]),
    ),
  });

  const prepararErp = () => {
    erp.reset();
    envios.reset();
    erp.proximoNunota = 88499;
    erp.produto(500, { codvol: 'PC', preco: 60, descrprod: 'PECA TESTE' });
    for (const [nunota, p] of Object.entries(pedidosBanco)) {
      erp.semear(
        { nunota: Number(nunota), codparc: p.codparc, codvend: p.codvend, codtipvenda: 60 },
        [{ codprod: 500, qtdneg: 2, vlrunit: 60, codvol: 'PC' }],
      );
      // Rascunho do B2B, marcado "Aguarda Complemento" (pode ser principal).
      envios.semear({
        uuid: `uuid-${nunota}`,
        nunota: Number(nunota),
        revisao: 1,
        codparc: p.codparc,
        codvend: p.codvend,
        aguarda_complemento: true,
      });
    }
  };

  const negotiationService = {
    list: jest.fn(async (codvend?: number) => [{ codtipvenda: 60, codvend }]),
    exigirAutorizada: jest.fn(async () => undefined),
  };

  const customerService = {
    criarEnderecoEntrega: jest.fn(async (codparc: number) => ({
      codparc,
      codcontato: 42,
      descricao: 'ENTREGA TESTE',
    })),
  };

  const usuarios: Record<string, any> = {
    '1': {
      id: 1n,
      name: 'Empresa Exemplo',
      email: 'cliente@teste.invalid',
      role: 'empresa',
      released: true,
      permissions: [
        { permission: PERMISSOES.PEDIDOS_VER },
        { permission: PERMISSOES.PEDIDOS_CRIAR },
        { permission: PERMISSOES.NEGOCIACOES_VER },
      ],
      user_integrations: [
        { type: 'company', seller_code: CODVEND_PROPRIO, erp_sync_id: String(CODPARC_EMPRESA) },
      ],
    },
    '2': {
      id: 2n,
      name: 'Vendedor Exemplo',
      email: 'vendedor@teste.invalid',
      role: 'vendedor',
      released: true,
      permissions: [
        { permission: PERMISSOES.PEDIDOS_VER },
        { permission: PERMISSOES.PEDIDOS_CRIAR },
        { permission: PERMISSOES.NEGOCIACOES_VER },
      ],
      user_integrations: [
        { type: 'vendor', seller_code: CODVEND_PROPRIO, erp_sync_id: '50' },
      ],
    },
    '3': {
      id: 3n,
      name: 'Admin Painel',
      email: 'admin@teste.invalid',
      role: 'admin',
      released: true,
      permissions: [],
      user_integrations: [],
    },
  };

  const prisma = {
    users: {
      findUnique: jest.fn(async ({ where }: { where: { id: number | bigint } }) => {
        return usuarios[String(where.id)] ?? null;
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

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      if (token === TOKEN_EMPRESA) {
        return { sid: 'sid-emp', userId: 1, codvend: CODVEND_PROPRIO };
      }
      if (token === TOKEN_VENDEDOR) {
        return { sid: 'sid-vend', userId: 2, codvend: CODVEND_PROPRIO };
      }
      if (token === TOKEN_ADMIN) {
        return { sid: 'sid-adm', userId: 3, codvend: null };
      }
      return null;
    }),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;

    const modulo = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'default', limit: 12_000, ttl: 60_000 }]),
      ],
      controllers: [OrderController, NegotiationController, CustomerController],
      providers: [
        OrderService,
        OrderCreateThrottlerGuard,
        AcessoService,
        { provide: ClientesErpService, useValue: clientesErp },
        { provide: PedidoErpService, useValue: erp },
        { provide: ClientesEntregaService, useValue: fakeEntrega() },
        { provide: NegotiationService, useValue: negotiationService },
        { provide: CustomerService, useValue: customerService },
        {
          provide: SettingsService,
          useValue: {
            codtipvendasMercadoPagoConfigurados: jest.fn(async () => new Set<number>()),
            codtipvendaMercadoPago: jest.fn(async () => null),
            credenciaisMercadoPago: jest.fn(async () => ({
              ativo: false,
              modo: 'teste',
              cnpj_teste: null,
              meios_disponiveis: { cartao: false, pix: false, boleto: false },
            })),
          },
        },
        { provide: PrismaService, useValue: prisma },
        { provide: TokenService, useValue: tokens },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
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
    jest.restoreAllMocks();
    jest.clearAllMocks();
    prepararErp();
    jest.spyOn(erp, 'cabecalho');
  });

  const incluido = () => {
    expect(erp.chamadas.incluir).toHaveLength(1);
    return erp.chamadas.incluir[0];
  };

  const auth = (token: string) => ({
    'X-API-KEY': API_KEY,
    Authorization: `Bearer ${token}`,
  });

  const payloadPedidoBase = (overrides: Record<string, unknown> = {}) => ({
    uuid: randomUUID(),
    codparc: CODPARC_EMPRESA,
    codvend: CODVEND_PROPRIO,
    codemp: 1,
    codtipvenda: 60,
    itens: [{ codprod: 500, quantidade: 2 }],
    ...overrides,
  });

  describe('1) POST /orders', () => {
    it('cliente forjando origem="vendedor", codvend e codparc de terceiro grava como cliente (origem "empresa") com dados da sessão', async () => {
      const corpo = payloadPedidoBase({
        origem: 'vendedor',
        codparc: CODPARC_TERCEIRO,
        codvend: CODVEND_OUTRO,
      });
      const res = await request(app.getHttpServer())
        .post('/orders')
        .set(auth(TOKEN_EMPRESA))
        .send(corpo)
        .expect(200);

      const pedido = incluido();
      expect(pedido.codparc).toBe(CODPARC_EMPRESA);
      expect(pedido.codvend).toBe(CODVEND_PROPRIO);
      // A origem (antes TOP 1000 + AD_ORIGEM "2") fica na marca do B2B e em order_submissions.
      const marca = `B2B ${corpo.uuid.replace(/-/g, '').slice(0, 12)}`;
      expect(pedido.observacao).toBe(`[${marca} cliente]`);
      expect(envios.porNunota(res.body.data.nunota)).toMatchObject({
        origem: 'empresa',
        codparc: CODPARC_EMPRESA,
        codvend: CODVEND_PROPRIO,
      });
    });

    it('cliente forjando preco_ajustado (mesmo com origem="vendedor") recebe 403 sem chamar o ERP', async () => {
      await request(app.getHttpServer())
        .post('/orders')
        .set(auth(TOKEN_EMPRESA))
        .send(
          payloadPedidoBase({
            origem: 'vendedor',
            itens: [{ codprod: 500, quantidade: 2, preco_ajustado: 1.5 }],
          }),
        )
        .expect(403);

      expect(erp.escritas).toBe(0);
      expect(erp.chamadas.precos).toHaveLength(0);
      expect(envios.size()).toBe(Object.keys(pedidosBanco).length);
    });

    it('vendedor forjando origem="empresa" tem origem forçada para "vendedor"', async () => {
      const res = await request(app.getHttpServer())
        .post('/orders')
        .set(auth(TOKEN_VENDEDOR))
        .send(
          payloadPedidoBase({
            origem: 'empresa',
            codparc: CODPARC_CARTEIRA,
            codvend: CODVEND_PROPRIO,
          }),
        )
        .expect(200);

      const pedido = incluido();
      expect(pedido.codparc).toBe(CODPARC_CARTEIRA);
      expect(pedido.codvend).toBe(CODVEND_PROPRIO);
      expect(pedido.observacao).toMatch(/^\[B2B [0-9a-f]{12} vendedor\]$/);
      expect(envios.porNunota(res.body.data.nunota)!.origem).toBe('vendedor');
    });

    it('vendedor enviando codparc fora da carteira recebe 403', async () => {
      await request(app.getHttpServer())
        .post('/orders')
        .set(auth(TOKEN_VENDEDOR))
        .send(
          payloadPedidoBase({
            origem: 'vendedor',
            codparc: CODPARC_TERCEIRO,
            codvend: CODVEND_PROPRIO,
          }),
        )
        .expect(403);

      expect(erp.escritas).toBe(0);
      expect(erp.chamadas.precos).toHaveLength(0);
    });

    it('vendedor enviando codvend de outro vendedor recebe 403', async () => {
      await request(app.getHttpServer())
        .post('/orders')
        .set(auth(TOKEN_VENDEDOR))
        .send(
          payloadPedidoBase({
            origem: 'vendedor',
            codparc: CODPARC_CARTEIRA,
            codvend: CODVEND_OUTRO,
          }),
        )
        .expect(403);

      expect(erp.escritas).toBe(0);
      expect(erp.chamadas.precos).toHaveLength(0);
    });

    it('vendedor dentro da carteira com preco_ajustado continua funcionando normalmente', async () => {
      const res = await request(app.getHttpServer())
        .post('/orders')
        .set(auth(TOKEN_VENDEDOR))
        .send(
          payloadPedidoBase({
            origem: 'vendedor',
            codparc: CODPARC_CARTEIRA,
            codvend: CODVEND_PROPRIO,
            itens: [{ codprod: 500, quantidade: 2, preco_ajustado: 58.0 }],
          }),
        )
        .expect(200);

      // Abaixo do preço do ERP (60): vira desconto no item.
      expect(incluido().itens[0]).toMatchObject({
        codprod: 500,
        valor_unitario: 60,
        valor_desconto: 4,
      });
      expect(res.body.data.avisos).toHaveLength(1);
    });

    it('admin sem vínculo de vendedor não pode emitir pedido (403)', async () => {
      await request(app.getHttpServer())
        .post('/orders')
        .set(auth(TOKEN_ADMIN))
        .send(payloadPedidoBase({ origem: 'vendedor', codparc: CODPARC_CARTEIRA }))
        .expect(403);

      expect(erp.escritas).toBe(0);
    });
  });

  describe('2) GET /negotiations?seller_id=<N>', () => {
    it('cliente forjando seller_id de outro vendedor tem o parâmetro ignorado e usa o vendedor da sessão', async () => {
      await request(app.getHttpServer())
        .get(`/negotiations?seller_id=${CODVEND_OUTRO}&codparc=${CODPARC_TERCEIRO}`)
        .set(auth(TOKEN_EMPRESA))
        .expect(200);

      // Empresa: sempre o próprio cliente, para o filtro do grupo de autorização.
      expect(negotiationService.list).toHaveBeenCalledWith(CODVEND_PROPRIO, CODPARC_EMPRESA);
    });

    it('vendedor com codparc da carteira filtra pelo cliente; fora da carteira recebe 403', async () => {
      await request(app.getHttpServer())
        .get(`/negotiations?codparc=${CODPARC_CARTEIRA}`)
        .set(auth(TOKEN_VENDEDOR))
        .expect(200);
      expect(negotiationService.list).toHaveBeenCalledWith(CODVEND_PROPRIO, CODPARC_CARTEIRA);

      negotiationService.list.mockClear();
      await request(app.getHttpServer())
        .get(`/negotiations?codparc=${CODPARC_TERCEIRO}`)
        .set(auth(TOKEN_VENDEDOR))
        .expect(403);
      expect(negotiationService.list).not.toHaveBeenCalled();
    });

    it('vendedor informando seller_id de outro vendedor recebe 403', async () => {
      await request(app.getHttpServer())
        .get(`/negotiations?seller_id=${CODVEND_OUTRO}`)
        .set(auth(TOKEN_VENDEDOR))
        .expect(403);

      expect(negotiationService.list).not.toHaveBeenCalled();
    });

    it('vendedor informando o próprio seller_id (ou omitindo) continua funcionando', async () => {
      await request(app.getHttpServer())
        .get(`/negotiations?seller_id=${CODVEND_PROPRIO}`)
        .set(auth(TOKEN_VENDEDOR))
        .expect(200);

      expect(negotiationService.list).toHaveBeenCalledWith(CODVEND_PROPRIO);

      negotiationService.list.mockClear();
      await request(app.getHttpServer())
        .get('/negotiations')
        .set(auth(TOKEN_VENDEDOR))
        .expect(200);

      expect(negotiationService.list).toHaveBeenCalledWith(CODVEND_PROPRIO);
    });

    it('admin pode consultar negociações de qualquer seller_id', async () => {
      await request(app.getHttpServer())
        .get(`/negotiations?seller_id=${CODVEND_OUTRO}`)
        .set(auth(TOKEN_ADMIN))
        .expect(200);

      expect(negotiationService.list).toHaveBeenCalledWith(CODVEND_OUTRO);
    });
  });

  describe('3) POST /orders/:nunota/confirmar', () => {
    it('cliente tentando confirmar pedido de outro parceiro recebe 403', async () => {
      await request(app.getHttpServer())
        .post(`/orders/${NUNOTA_TERCEIRO}/confirmar`)
        .set(auth(TOKEN_EMPRESA))
        .expect(403);

      expect(erp.escritas).toBe(0);
      expect(envios.porNunota(NUNOTA_TERCEIRO)!.enviado_em).toBeNull();
    });

    it('cliente confirmando o próprio pedido funciona (200), sem chamar o ERP', async () => {
      await request(app.getHttpServer())
        .post(`/orders/${NUNOTA_EMPRESA}/confirmar`)
        .set(auth(TOKEN_EMPRESA))
        .expect(200);

      expect(envios.porNunota(NUNOTA_EMPRESA)!.enviado_em).toBeInstanceOf(Date);
      expect(erp.escritas).toBe(0);
    });

    it('vendedor tentando confirmar pedido fora da carteira recebe 403', async () => {
      await request(app.getHttpServer())
        .post(`/orders/${NUNOTA_TERCEIRO}/confirmar`)
        .set(auth(TOKEN_VENDEDOR))
        .expect(403);

      expect(erp.escritas).toBe(0);
      expect(envios.porNunota(NUNOTA_TERCEIRO)!.enviado_em).toBeNull();
    });

    it('vendedor confirmando pedido da própria carteira funciona (200), sem chamar o ERP', async () => {
      await request(app.getHttpServer())
        .post(`/orders/${NUNOTA_CARTEIRA}/confirmar`)
        .set(auth(TOKEN_VENDEDOR))
        .expect(200);

      expect(envios.porNunota(NUNOTA_CARTEIRA)!.enviado_em).toBeInstanceOf(Date);
      expect(erp.escritas).toBe(0);
    });
  });

  describe('4) GET /orders/:nunota/principal?codparc=<N>', () => {
    it('cliente forjando codparc de outro parceiro recebe 403 sem consultar pedido', async () => {
      await request(app.getHttpServer())
        .get(`/orders/${NUNOTA_TERCEIRO}/principal?codparc=${CODPARC_TERCEIRO}`)
        .set(auth(TOKEN_EMPRESA))
        .expect(403);

      expect(erp.cabecalho).not.toHaveBeenCalled();
    });

    it('cliente consultando pedido principal próprio recebe 200', async () => {
      const res = await request(app.getHttpServer())
        .get(`/orders/${NUNOTA_EMPRESA}/principal?codparc=${CODPARC_EMPRESA}`)
        .set(auth(TOKEN_EMPRESA))
        .expect(200);

      expect(res.body.data.nunota).toBe(NUNOTA_EMPRESA);
    });

    it('vendedor consultando codparc fora da carteira recebe 403', async () => {
      await request(app.getHttpServer())
        .get(`/orders/${NUNOTA_TERCEIRO}/principal?codparc=${CODPARC_TERCEIRO}`)
        .set(auth(TOKEN_VENDEDOR))
        .expect(403);

      expect(erp.cabecalho).not.toHaveBeenCalled();
    });

    it('vendedor consultando codparc dentro da carteira recebe 200', async () => {
      const res = await request(app.getHttpServer())
        .get(`/orders/${NUNOTA_CARTEIRA}/principal?codparc=${CODPARC_CARTEIRA}`)
        .set(auth(TOKEN_VENDEDOR))
        .expect(200);

      expect(res.body.data.nunota).toBe(NUNOTA_CARTEIRA);
    });
  });

  describe('5) POST /customers/:codparc/enderecos', () => {
    const corpoEndereco = {
      cep: '74000000',
      numero: '100',
      descricao: 'Filial Exemplo',
    };

    it('cliente tentando cadastrar endereço em outro parceiro recebe 403', async () => {
      await request(app.getHttpServer())
        .post(`/customers/${CODPARC_TERCEIRO}/enderecos`)
        .set(auth(TOKEN_EMPRESA))
        .send(corpoEndereco)
        .expect(403);

      expect(customerService.criarEnderecoEntrega).not.toHaveBeenCalled();
    });

    it('cliente cadastrando endereço na própria conta funciona (200)', async () => {
      await request(app.getHttpServer())
        .post(`/customers/${CODPARC_EMPRESA}/enderecos`)
        .set(auth(TOKEN_EMPRESA))
        .send(corpoEndereco)
        .expect(200);

      expect(customerService.criarEnderecoEntrega).toHaveBeenCalledWith(
        CODPARC_EMPRESA,
        expect.objectContaining({ cep: '74000000', numero: '100' }),
      );
    });

    it('vendedor tentando cadastrar endereço em cliente fora da carteira recebe 403', async () => {
      await request(app.getHttpServer())
        .post(`/customers/${CODPARC_TERCEIRO}/enderecos`)
        .set(auth(TOKEN_VENDEDOR))
        .send(corpoEndereco)
        .expect(403);

      expect(customerService.criarEnderecoEntrega).not.toHaveBeenCalled();
    });

    it('vendedor cadastrando endereço em cliente da carteira funciona (200)', async () => {
      await request(app.getHttpServer())
        .post(`/customers/${CODPARC_CARTEIRA}/enderecos`)
        .set(auth(TOKEN_VENDEDOR))
        .send(corpoEndereco)
        .expect(200);

      expect(customerService.criarEnderecoEntrega).toHaveBeenCalledWith(
        CODPARC_CARTEIRA,
        expect.objectContaining({ cep: '74000000', numero: '100' }),
      );
    });
  });
});
