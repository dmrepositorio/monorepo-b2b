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
import { SankhyaService } from '../../modules/sankhya/sankhya.service';
import { SankhyaRepository } from '../../modules/sankhya/sankhya.repository';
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

  const sankhya = {
    usuario: 'TECNICO_TESTE',
    queryFirst: jest.fn(async (sql: string) => {
      if (/from tgfcab c/i.test(sql)) {
        const matchNunota = /c\.nunota\s*=\s*(\d+)/i.exec(sql);
        const nunota = Number(matchNunota?.[1] ?? 0);
        const p = pedidosBanco[nunota];
        if (!p) return null;
        // Respeita o case when 1 = 0 usado para sessão de empresa.
        const temCarteiraSql = !/case when 1 = 0/i.test(sql);
        return {
          codvend: p.codvend,
          codparc: p.codparc,
          da_carteira: temCarteiraSql ? p.da_carteira : 0,
        };
      }

      if (/from tgfpar p\b/i.test(sql)) {
        const matchParc = /p\.codparc\s*=\s*(\d+)/i.exec(sql);
        const matchVend = /p\.CODVEND\s*=\s*(\d+)/i.exec(sql);
        const codparc = Number(matchParc?.[1] ?? 0);
        const codvend = Number(matchVend?.[1] ?? 0);
        if (codvend === CODVEND_PROPRIO && codparc === CODPARC_CARTEIRA) {
          return { codparc: CODPARC_CARTEIRA };
        }
        return null;
      }

      return null;
    }),
    invokeCom: jest.fn(async (servico: string, _payload?: unknown) => {
      if (servico === 'CACSP.incluirNota') {
        return { pk: { NUNOTA: { $: '88500' } } };
      }
      return {};
    }),
    saveRecord: jest.fn(
      async (_entidade: string, _campos?: unknown, _chave?: unknown) => ({}),
    ),
    invoke: jest.fn(async (_servico: string, _payload?: unknown) => ({})),
  };

  const repo = {
    findTopVigente: jest.fn(async () => ({ dhalter: '01/01/2026 00:00:00' })),
    findUnidadesVenda: jest.fn(async () => [
      { codprod: 500, codvol: 'PC', fator: 1, padrao: 'S' },
    ]),
    findCodtabDoCliente: jest.fn(async () => 1),
    findPrecosPromocao: jest.fn(async () => [
      { codprod: 500, preco: 60, preco_promo: null },
    ]),
    findDadosItem: jest.fn(async () => ({
      codlocal: 1,
      codvol: 'PC',
      bloqueados: 0,
      saldo_bloqueado: 0,
      saldo_livre: 50,
    })),
    findAgoraDoBanco: jest.fn(async () => '02/12/2026 10:00:00'),
    findItensByNunota: jest.fn(async () => [
      {
        sequencia: 1,
        codprod: 500,
        descrprod: 'PECA TESTE',
        referencia: 'REF-500',
        qtdneg: 2,
        vlrunit: 60,
        precobase: 60,
        vlrtot: 120,
        vlrdesc: 0,
        percdesc: 0,
        codvol: 'PC',
        fator: 1,
      },
    ]),
    findTransporteByNunota: jest.fn(async () => ({
      codparctransp: 1,
      redespacho: 1,
      cidade: 10,
      cidade_parceiro: 10,
    })),
    findTranspSocial: jest.fn(async () => 1),
    findFretePedido: jest.fn(async () => null),
    findPedidoByNunota: jest.fn(async (nunota: number) => ({
      nunota,
      numnota: 0,
      dtneg: '02/12/2026',
      codparc: CODPARC_EMPRESA,
      nomeparc: 'EMPRESA EXEMPLO',
      cgc_cpf: '11222333000181',
      vlrnota: 120,
      statusnota: 'A',
      pendente: 'S',
      codtipoper: nunota === NUNOTA_CARTEIRA ? 1008 : 1000,
      codemp: 1,
      codvend: CODVEND_PROPRIO,
      ad_offline: 'S',
    })),
    findNegociacaoDoPedido: jest.fn(async () => ({
      taxajuro: 5,
      vlrmaxvenda: 10000,
      vlrnota: 120,
    })),
    findToleranciaDesconto: jest.fn(async () => 2),
    pedidoExigePix: jest.fn(async () => false),
    findPedidoPrincipal: jest.fn(async (nunota: number) => {
      const dono = pedidosBanco[nunota]?.codparc;
      if (!dono) return null;
      return {
        nunota,
        codparc: dono,
        aguarda_complemento: 'S',
        faturado: 'N',
        codcontato_entrega: null,
        endereco_entrega: null,
        cidade_entrega: null,
        codparctransp: 1,
        nometransp: 'TRANSP EXEMPLO',
        codtipvenda: 60,
        descrtipvenda: '28 DIAS',
      };
    }),
  };

  const negotiationService = {
    list: jest.fn(async (codvend?: number) => [{ codtipvenda: 60, codvend }]),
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
    order_submissions: {
      create: jest.fn(async () => ({})),
      update: jest.fn(async () => ({})),
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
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
        { provide: SankhyaService, useValue: sankhya },
        { provide: SankhyaRepository, useValue: repo },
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
    jest.clearAllMocks();
  });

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
    it('cliente forjando origem="vendedor", codvend e codparc de terceiro grava como empresa (TOP 1000, AD_ORIGEM="2") com dados da sessão', async () => {
      await request(app.getHttpServer())
        .post('/orders')
        .set(auth(TOKEN_EMPRESA))
        .send(
          payloadPedidoBase({
            origem: 'vendedor',
            codparc: CODPARC_TERCEIRO,
            codvend: CODVEND_OUTRO,
          }),
        )
        .expect(200);

      const chamadaIncluir = sankhya.invokeCom.mock.calls.find(
        ([servico]) => servico === 'CACSP.incluirNota',
      );
      expect(chamadaIncluir).toBeDefined();
      const cabecalho = (chamadaIncluir![1] as any).nota.cabecalho;
      expect(cabecalho.CODPARC.$).toBe(String(CODPARC_EMPRESA));
      expect(cabecalho.CODVEND.$).toBe(String(CODVEND_PROPRIO));
      expect(cabecalho.CODTIPOPER.$).toBe('1000');

      const chamadaSaveCab = sankhya.saveRecord.mock.calls.find(
        ([entidade]) => entidade === 'CabecalhoNota',
      );
      expect(chamadaSaveCab).toBeDefined();
      expect((chamadaSaveCab![1] as any).AD_ORIGEM).toBe('2');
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

      expect(sankhya.invokeCom).not.toHaveBeenCalled();
      expect(sankhya.saveRecord).not.toHaveBeenCalled();
    });

    it('vendedor forjando origem="empresa" tem origem forçada para "vendedor" (TOP 1008, AD_ORIGEM="1")', async () => {
      await request(app.getHttpServer())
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

      const chamadaIncluir = sankhya.invokeCom.mock.calls.find(
        ([servico]) => servico === 'CACSP.incluirNota',
      );
      const cabecalho = (chamadaIncluir![1] as any).nota.cabecalho;
      expect(cabecalho.CODTIPOPER.$).toBe('1008');
      expect(cabecalho.CODPARC.$).toBe(String(CODPARC_CARTEIRA));
      expect(cabecalho.CODVEND.$).toBe(String(CODVEND_PROPRIO));

      const chamadaSaveCab = sankhya.saveRecord.mock.calls.find(
        ([entidade]) => entidade === 'CabecalhoNota',
      );
      expect((chamadaSaveCab![1] as any).AD_ORIGEM).toBe('1');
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

      expect(sankhya.invokeCom).not.toHaveBeenCalled();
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

      expect(sankhya.invokeCom).not.toHaveBeenCalled();
    });

    it('vendedor dentro da carteira com preco_ajustado continua funcionando normalmente', async () => {
      await request(app.getHttpServer())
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

      const chamadaAjuste = sankhya.invokeCom.mock.calls.find(
        ([servico]) => servico === 'CACSP.incluirAlterarItemNota',
      );
      expect(chamadaAjuste).toBeDefined();
    });

    it('admin sem vínculo de vendedor não pode emitir pedido (403)', async () => {
      await request(app.getHttpServer())
        .post('/orders')
        .set(auth(TOKEN_ADMIN))
        .send(payloadPedidoBase({ origem: 'vendedor', codparc: CODPARC_CARTEIRA }))
        .expect(403);
    });
  });

  describe('2) GET /negotiations?seller_id=<N>', () => {
    it('cliente forjando seller_id de outro vendedor tem o parâmetro ignorado e usa o vendedor da sessão', async () => {
      await request(app.getHttpServer())
        .get(`/negotiations?seller_id=${CODVEND_OUTRO}`)
        .set(auth(TOKEN_EMPRESA))
        .expect(200);

      expect(negotiationService.list).toHaveBeenCalledWith(CODVEND_PROPRIO);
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

      expect(sankhya.invokeCom).not.toHaveBeenCalled();
      expect(sankhya.saveRecord).not.toHaveBeenCalled();
    });

    it('cliente confirmando o próprio pedido funciona (200)', async () => {
      await request(app.getHttpServer())
        .post(`/orders/${NUNOTA_EMPRESA}/confirmar`)
        .set(auth(TOKEN_EMPRESA))
        .expect(200);

      expect(sankhya.invokeCom).toHaveBeenCalledWith(
        'CACSP.confirmarNota',
        expect.anything(),
      );
    });

    it('vendedor tentando confirmar pedido fora da carteira recebe 403', async () => {
      await request(app.getHttpServer())
        .post(`/orders/${NUNOTA_TERCEIRO}/confirmar`)
        .set(auth(TOKEN_VENDEDOR))
        .expect(403);

      expect(sankhya.invokeCom).not.toHaveBeenCalled();
      expect(sankhya.saveRecord).not.toHaveBeenCalled();
    });

    it('vendedor confirmando pedido da própria carteira funciona (200)', async () => {
      await request(app.getHttpServer())
        .post(`/orders/${NUNOTA_CARTEIRA}/confirmar`)
        .set(auth(TOKEN_VENDEDOR))
        .expect(200);

      // TOP 1008 (vendedor) tira AD_OFFLINE sem disparar CACSP.confirmarNota.
      expect(sankhya.saveRecord).toHaveBeenCalledWith(
        'CabecalhoNota',
        { AD_OFFLINE: '' },
        { NUNOTA: NUNOTA_CARTEIRA },
      );
      expect(sankhya.invokeCom).not.toHaveBeenCalled();
    });
  });

  describe('4) GET /orders/:nunota/principal?codparc=<N>', () => {
    it('cliente forjando codparc de outro parceiro recebe 403 sem consultar pedido', async () => {
      await request(app.getHttpServer())
        .get(`/orders/${NUNOTA_TERCEIRO}/principal?codparc=${CODPARC_TERCEIRO}`)
        .set(auth(TOKEN_EMPRESA))
        .expect(403);

      expect(repo.findPedidoPrincipal).not.toHaveBeenCalled();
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

      expect(repo.findPedidoPrincipal).not.toHaveBeenCalled();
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
