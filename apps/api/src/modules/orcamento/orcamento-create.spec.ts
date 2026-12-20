import 'reflect-metadata';
import {
  BadRequestException,
  ForbiddenException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';

// Evita carregar pdfkit/fontkit (ESM puro) em testes que exercitam apenas POST /orcamentos.
jest.mock('./orcamento-pdf.builder', () => ({
  gerarPdfOrcamento: jest.fn(async () => Buffer.from('%PDF-1.4')),
}));

import { OrcamentoController } from './orcamento.controller';
import { OrcamentoService } from './orcamento.service';
import { CreateOrcamentoDto } from './dto/create-orcamento.dto';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { ClientesEntregaService } from '../erp-gateway/clientes-entrega.service';
import { ComercialErpService } from '../erp-gateway/comercial-erp.service';
import { NegotiationService } from '../negotiation/negotiation.service';
import { PedidoErpService } from '../order/pedido-erp.service';
import { ProductImageService } from '../product-image/product-image.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { AcessoService } from '../../common/auth/acesso.service';
import type { Sessao } from '../../common/auth/session.decorator';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { PERMISSOES } from '../admin/permissions.catalog';

const API_KEY = 'chave-de-teste-orcamentos';

const TOKEN_EMPRESA = 'token-empresa-b2b33';
const TOKEN_VENDEDOR = 'token-vendedor-b2b33';
const TOKEN_ADMIN_SEM_VEND = 'token-admin-sem-vend-b2b33';

const CODPARC_EMPRESA = 1001;
const CODPARC_CARTEIRA = 2001;
const CODVEND_VENDEDOR = 301;

function payloadBase(overrides: Record<string, unknown> = {}) {
  return {
    codparc: CODPARC_CARTEIRA,
    codemp: 1,
    itens: [{ codprod: 500, quantidade: 2 }],
    ...overrides,
  };
}

describe('POST /orcamentos — controle de preço sem podeAjustarPreco (B2B-33 / B2B-35)', () => {
  let app: INestApplication;
  let orcamentoService: OrcamentoService;
  let proximoOrcamentoId = 1n;

  const usuarios: Record<
    string,
    {
      id: bigint;
      nome: string;
      email: string;
      role: 'empresa' | 'vendedor' | 'admin';
      codvendSessao: number | null;
      permissoes: string[];
      integrations: { type: string; seller_code: number | null; erp_sync_id: string | null }[];
    }
  > = {
    [TOKEN_EMPRESA]: {
      id: 101n,
      nome: 'Empresa Cliente',
      email: 'empresa@exemplo.com',
      role: 'empresa',
      codvendSessao: CODVEND_VENDEDOR,
      permissoes: [PERMISSOES.PEDIDOS_CRIAR, PERMISSOES.PEDIDOS_VER],
      integrations: [
        { type: 'company', seller_code: CODVEND_VENDEDOR, erp_sync_id: String(CODPARC_EMPRESA) },
      ],
    },
    [TOKEN_VENDEDOR]: {
      id: 201n,
      nome: 'Vendedor Carteira',
      email: 'vendedor@exemplo.com',
      role: 'vendedor',
      codvendSessao: CODVEND_VENDEDOR,
      permissoes: [PERMISSOES.PEDIDOS_CRIAR, PERMISSOES.PEDIDOS_VER],
      integrations: [
        { type: 'vendor', seller_code: CODVEND_VENDEDOR, erp_sync_id: String(CODVEND_VENDEDOR) },
      ],
    },
    [TOKEN_ADMIN_SEM_VEND]: {
      id: 301n,
      nome: 'Admin Backoffice',
      email: 'admin@exemplo.com',
      role: 'admin',
      codvendSessao: null,
      permissoes: [PERMISSOES.PEDIDOS_CRIAR, PERMISSOES.PEDIDOS_VER],
      integrations: [],
    },
  };

  const prisma = {
    orcamentos: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: proximoOrcamentoId++,
        ...data,
        created_at: new Date('2026-12-02T15:00:00.000Z'),
      })),
    },
    users: {
      findUnique: jest.fn(async ({ where }: { where: { id: bigint } }) => {
        const u = Object.values(usuarios).find((x) => x.id === where.id);
        if (!u) return null;
        return {
          id: u.id,
          name: u.nome,
          email: u.email,
          documento: u.role === 'empresa' ? '11222333000181' : null,
          role: u.role,
          released: true,
          permissions: u.permissoes.map((permission) => ({ permission })),
          user_integrations: u.integrations,
        };
      }),
    },
  };

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      const u = usuarios[token];
      return u ? { sid: `sid-${token}`, userId: u.id, codvend: u.codvendSessao } : null;
    }),
  };


  type ItemPreco = { codprod: number; codvol: string; quantidade: number };
  /** Preço do ERP (`/v1/precos/contextualizado`): 100 por unidade pedida. */
  const precoCem = (itens: ItemPreco[]) =>
    new Map(itens.map((i) => [`${i.codprod}|${i.codvol}`, 100]));

  const pedidoErp = {
    notaModelo: jest.fn(async () => ({
      nunota: 9001,
      codemp: 1,
      codtipoper: 1002,
      codtipvenda: 42,
    })),
    unidades: jest.fn(async (codprods: number[]) =>
      codprods.map((codprod) => ({
        codprod,
        codvol: 'PC',
        descrvol: 'PECA',
        fator: 1,
        multipvlr: 1,
      })),
    ),
    precos: jest.fn<Promise<Map<string, number>>, [unknown, ItemPreco[]]>(
      async (_ctx, itens) => precoCem(itens),
    ),
  };

  const clientes = {
    // Carteira do vendedor pelo caminho do AcessoService que este teste cobre.
    daCarteira: jest.fn(
      async (codparc: number, codvend: number) =>
        codvend === CODVEND_VENDEDOR && codparc === CODPARC_CARTEIRA,
    ),
    endereco: jest.fn(async (codparc: number, codvend?: number) =>
      codvend === CODVEND_VENDEDOR && codparc === CODPARC_CARTEIRA ? { codparc } : null,
    ),
    pedido: jest.fn(async () => null),
    porCodigo: jest.fn(async (codparc: number) => ({
      codparc,
      codvend: CODVEND_VENDEDOR,
      razaosocial: `CLIENTE ${codparc} LTDA`,
      nomeparc: `CLIENTE ${codparc}`,
      cgc_cpf: '11222333000181',
      identinscestad: '123456',
      email: 'cliente@exemplo.com',
      emailnfe: null,
      tipo_logradouro: 'RUA',
      logradouro: 'EXEMPLO',
      numend: '100',
      complemento: null,
      bairro: 'CENTRO',
      cidade: 'GOIANIA',
      uf: 'GO',
      cep: '74000000',
    })),
  };

  const entrega = {
    enderecos: jest.fn(async () => []),
  };

  const erp = {
    perfilParceiro: jest.fn(async () => 'OFICINA'),
    vendedor: jest.fn(async (codvend: number) => ({
      apelido: `V${codvend}`,
      nome: `Vendedor ${codvend}`,
      email: `vend-${codvend}@exemplo.com`,
    })),
    produtosOrcamento: jest.fn(async (codprods: number[]) =>
      codprods.map((codprod) => ({
        codprod,
        descrprod: `PECA ${codprod}`,
        compldesc: null,
        referencia: `REF-${codprod}`,
        marca: 'MARCA X',
        codvol: 'PC',
      })),
    ),
    nomeParceiro: jest.fn(async () => 'TRANSPORTADORA TESTE'),
  };

  const negociacoes = {
    findAtivasPorCodigo: jest.fn(async () => new Map()),
    exigirAutorizada: jest.fn(async () => undefined),
  };

  const images = {
    capas: jest.fn(async () => new Map<number, string>()),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;

    const modulo = await Test.createTestingModule({
      controllers: [OrcamentoController],
      providers: [
        OrcamentoService,
        AcessoService,
        { provide: ClientesErpService, useValue: clientes },
        { provide: ClientesEntregaService, useValue: entrega },
        { provide: ComercialErpService, useValue: erp },
        { provide: PedidoErpService, useValue: pedidoErp },
        { provide: NegotiationService, useValue: negociacoes },
        { provide: ProductImageService, useValue: images },
        { provide: PrismaService, useValue: prisma },
        { provide: TokenService, useValue: tokens },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    orcamentoService = modulo.get(OrcamentoService);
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
    await app.close();
  });

  beforeEach(() => {
    proximoOrcamentoId = 1n;
    jest.clearAllMocks();
  });

  const postOrcamento = (body: Record<string, unknown>, token: string) =>
    request(app.getHttpServer())
      .post('/orcamentos')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  function esperarSemConsultaErpNemGravacao() {
    expect(prisma.orcamentos.create).not.toHaveBeenCalled();
    expect(clientes.porCodigo).not.toHaveBeenCalled();
    expect(erp.perfilParceiro).not.toHaveBeenCalled();
    expect(erp.vendedor).not.toHaveBeenCalled();
    expect(erp.produtosOrcamento).not.toHaveBeenCalled();
    expect(erp.nomeParceiro).not.toHaveBeenCalled();
    expect(negociacoes.findAtivasPorCodigo).not.toHaveBeenCalled();
    expect(entrega.enderecos).not.toHaveBeenCalled();
    expect(pedidoErp.unidades).not.toHaveBeenCalled();
    expect(pedidoErp.precos).not.toHaveBeenCalled();
    expect(pedidoErp.notaModelo).not.toHaveBeenCalled();
    expect(images.capas).not.toHaveBeenCalled();
  }

  describe('(a) sessão sem podeAjustarPreco + preco_ajustado -> 403 sem consultar ERP nem gravar', () => {
    it('conta empresa enviando preco_ajustado em um item recebe 403 com texto exato do /orders e não consulta ERP nem grava', async () => {
      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_EMPRESA,
          itens: [
            { codprod: 500, quantidade: 1 },
            { codprod: 501, quantidade: 2, preco_ajustado: 1.5 },
          ],
        }),
        TOKEN_EMPRESA,
      ).expect(403);

      expect(res.body.error).toBe('Só o vendedor pode ajustar o preço.');
      esperarSemConsultaErpNemGravacao();
    });

    it('conta admin sem vínculo de vendedor enviando preco_ajustado recebe 403 sem consultar ERP nem gravar', async () => {
      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_CARTEIRA,
          itens: [{ codprod: 500, quantidade: 2, preco_ajustado: 50 }],
        }),
        TOKEN_ADMIN_SEM_VEND,
      ).expect(403);

      expect(res.body.error).toBe('Só o vendedor pode ajustar o preço.');
      esperarSemConsultaErpNemGravacao();
    });

    it('chamada direta ao OrcamentoService.criar sem podeAjustarPreco e com preco_ajustado lança ForbiddenException antes do ERP/banco', async () => {
      const sessaoSemAjuste: Sessao = {
        id: 101,
        sid: 'sid-direto',
        nome: 'Empresa Cliente',
        email: 'empresa@exemplo.com',
        perfil: 'empresa',
        codvendSessao: CODVEND_VENDEDOR,
        codvend: null,
        codparc: CODPARC_EMPRESA,
        codemp: 1,
        origemPedido: 'empresa',
        podeAjustarPreco: false,
        permissoes: [PERMISSOES.PEDIDOS_CRIAR],
      };

      const dto: CreateOrcamentoDto = {
        codparc: CODPARC_EMPRESA,
        codemp: 1,
        itens: [{ codprod: 500, quantidade: 2, preco_ajustado: 10 }],
      };

      await expect(orcamentoService.criar(dto, sessaoSemAjuste)).rejects.toThrow(
        new ForbiddenException('Só o vendedor pode ajustar o preço.'),
      );
      esperarSemConsultaErpNemGravacao();
    });
  });

  describe('(b) sessão com podeAjustarPreco + preco_ajustado -> aceito com preço ajustado aplicado', () => {
    it('vendedor com preco_ajustado abaixo da tabela grava desconto e valor ajustado no snapshot', async () => {
      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_CARTEIRA,
          itens: [{ codprod: 500, quantidade: 2, preco_ajustado: 85 }],
        }),
        TOKEN_VENDEDOR,
      ).expect(200);

      expect(prisma.orcamentos.create).toHaveBeenCalledTimes(1);
      expect(res.body.valor_produtos).toBe(200);
      expect(res.body.valor_desconto).toBe(30);
      expect(res.body.valor_com_desconto).toBe(170);
      expect(res.body.valor_total).toBe(170);
      expect(res.body.itens).toHaveLength(1);
      expect(res.body.itens[0]).toMatchObject({
        codprod: 500,
        quantidade: 2,
        valor_unitario: 100,
        valor_desconto: 15,
        valor_com_desconto: 85,
        valor_total: 170,
      });
    });

    it('vendedor com preco_ajustado acima da tabela sobrescreve vlrOriginal e vlrLiquido como hoje', async () => {
      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_CARTEIRA,
          itens: [{ codprod: 500, quantidade: 2, preco_ajustado: 120 }],
        }),
        TOKEN_VENDEDOR,
      ).expect(200);

      expect(prisma.orcamentos.create).toHaveBeenCalledTimes(1);
      expect(res.body.valor_produtos).toBe(240);
      expect(res.body.valor_desconto).toBe(0);
      expect(res.body.valor_com_desconto).toBe(240);
      expect(res.body.valor_total).toBe(240);
      expect(res.body.itens[0]).toMatchObject({
        valor_unitario: 120,
        valor_desconto: 0,
        valor_com_desconto: 120,
        valor_total: 240,
      });
    });
  });

  describe('(c) qualquer papel sem preco_ajustado -> aceito como hoje', () => {
    it('conta empresa sem preco_ajustado cria orçamento usando o preço de tabela do ERP', async () => {
      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_EMPRESA,
          itens: [{ codprod: 500, quantidade: 2 }],
        }),
        TOKEN_EMPRESA,
      ).expect(200);

      expect(prisma.orcamentos.create).toHaveBeenCalledTimes(1);
      expect(res.body.codparc).toBe(CODPARC_EMPRESA);
      expect(res.body.valor_produtos).toBe(200);
      expect(res.body.valor_desconto).toBe(0);
      expect(res.body.valor_total).toBe(200);
      expect(res.body.itens[0]).toMatchObject({
        valor_unitario: 100,
        valor_com_desconto: 100,
        valor_total: 200,
      });
    });

    it('conta vendedor sem preco_ajustado cria orçamento usando o preço de tabela do ERP', async () => {
      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_CARTEIRA,
          itens: [{ codprod: 500, quantidade: 2 }],
        }),
        TOKEN_VENDEDOR,
      ).expect(200);

      expect(prisma.orcamentos.create).toHaveBeenCalledTimes(1);
      expect(res.body.codparc).toBe(CODPARC_CARTEIRA);
      expect(res.body.valor_total).toBe(200);
    });

    it('conta admin sem vínculo de vendedor e sem preco_ajustado cria orçamento como hoje', async () => {
      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_CARTEIRA,
          itens: [{ codprod: 500, quantidade: 2 }],
        }),
        TOKEN_ADMIN_SEM_VEND,
      ).expect(200);

      expect(prisma.orcamentos.create).toHaveBeenCalledTimes(1);
      expect(res.body.codparc).toBe(CODPARC_CARTEIRA);
      expect(res.body.valor_total).toBe(200);
    });
  });

  describe('(d) B2B-35 — sessão sem podeAjustarPreco + item sem preço no ERP -> 400 sem gravar', () => {
    const recusa = async (
      body: Record<string, unknown>,
      token: string,
      codprod = 500,
    ) => {
      const res = await postOrcamento(payloadBase(body), token).expect(400);
      expect(res.body.error).toBe(
        `Produto ${codprod} sem preço disponível para este cliente.`,
      );
      expect(prisma.orcamentos.create).not.toHaveBeenCalled();
    };

    it('recusa quando a consulta de preço do ERP falha, mesmo com valor_unitario no corpo', async () => {
      pedidoErp.precos.mockRejectedValueOnce(new Error('timeout ERP'));
      await recusa(
        { codparc: CODPARC_EMPRESA, itens: [{ codprod: 500, quantidade: 2, valor_unitario: 1.5 }] },
        TOKEN_EMPRESA,
      );
    });

    it('recusa quando falta a nota modelo e o orçamento não traz negociação', async () => {
      pedidoErp.notaModelo.mockRejectedValueOnce(new Error('sem nota modelo'));
      await recusa(
        { codparc: CODPARC_EMPRESA, itens: [{ codprod: 500, quantidade: 2, valor_unitario: 1.5 }] },
        TOKEN_EMPRESA,
      );
      expect(pedidoErp.precos).not.toHaveBeenCalled();
    });

    it('recusa quando o ERP não devolve preço para o produto', async () => {
      pedidoErp.precos.mockResolvedValueOnce(new Map());
      await recusa(
        { codparc: CODPARC_EMPRESA, itens: [{ codprod: 500, quantidade: 2, valor_unitario: 2.5 }] },
        TOKEN_EMPRESA,
      );
    });

    it('recusa quando o ERP devolve preço 0 para conta empresa', async () => {
      pedidoErp.precos.mockResolvedValueOnce(new Map([['500|PC', 0]]));
      await recusa(
        { codparc: CODPARC_EMPRESA, itens: [{ codprod: 500, quantidade: 2, valor_unitario: 10 }] },
        TOKEN_EMPRESA,
      );
    });

    it('recusa quando o ERP omite um dos itens, sem gravar parcialmente', async () => {
      pedidoErp.precos.mockResolvedValueOnce(new Map([['500|PC', 100]]));
      await recusa(
        {
          codparc: CODPARC_EMPRESA,
          itens: [
            { codprod: 500, quantidade: 1, valor_unitario: 100 },
            { codprod: 501, quantidade: 2, valor_unitario: 1.5 },
          ],
        },
        TOKEN_EMPRESA,
        501,
      );
    });

    it('recusa conta empresa sem preço no ERP mesmo quando não envia valor_unitario (não grava R$ 0,00)', async () => {
      pedidoErp.precos.mockResolvedValueOnce(new Map());
      await recusa({ codparc: CODPARC_EMPRESA, itens: [{ codprod: 500, quantidade: 2 }] }, TOKEN_EMPRESA);
    });

    it('recusa conta admin sem vínculo de vendedor (podeAjustarPreco: false) quando ERP não devolve preço', async () => {
      pedidoErp.precos.mockResolvedValueOnce(new Map());
      await recusa(
        { codparc: CODPARC_CARTEIRA, itens: [{ codprod: 500, quantidade: 2, valor_unitario: 1.5 }] },
        TOKEN_ADMIN_SEM_VEND,
      );
    });

    it('conta empresa enviando valor_unitario do corpo quando ERP devolve preço usa o preço oficial do ERP', async () => {
      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_EMPRESA,
          itens: [{ codprod: 500, quantidade: 2, valor_unitario: 1.5 }],
        }),
        TOKEN_EMPRESA,
      ).expect(200);

      expect(prisma.orcamentos.create).toHaveBeenCalledTimes(1);
      expect(res.body.valor_produtos).toBe(200);
      expect(res.body.valor_total).toBe(200);
      expect(res.body.itens[0]).toMatchObject({
        codprod: 500,
        valor_unitario: 100,
        valor_com_desconto: 100,
        valor_total: 200,
      });
    });
  });

  describe('(e) B2B-35 — sessão com podeAjustarPreco (vendedor) preserva fluxo atual sem preço no ERP', () => {
    it('vendedor sem preço no ERP continua usando valor_unitario do corpo como fallback', async () => {
      pedidoErp.precos.mockResolvedValueOnce(new Map());

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_CARTEIRA,
          itens: [{ codprod: 500, quantidade: 2, valor_unitario: 55 }],
        }),
        TOKEN_VENDEDOR,
      ).expect(200);

      expect(prisma.orcamentos.create).toHaveBeenCalledTimes(1);
      expect(res.body.valor_produtos).toBe(110);
      expect(res.body.valor_total).toBe(110);
      expect(res.body.itens[0]).toMatchObject({
        codprod: 500,
        valor_unitario: 55,
        valor_desconto: 0,
        valor_com_desconto: 55,
        valor_total: 110,
      });
    });

    it('vendedor com a consulta de preço falhando continua usando valor_unitario do corpo', async () => {
      pedidoErp.precos.mockRejectedValueOnce(new Error('timeout ERP'));

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_CARTEIRA,
          itens: [{ codprod: 500, quantidade: 2, valor_unitario: 60 }],
        }),
        TOKEN_VENDEDOR,
      ).expect(200);

      expect(prisma.orcamentos.create).toHaveBeenCalledTimes(1);
      expect(res.body.valor_total).toBe(120);
      expect(res.body.itens[0]).toMatchObject({
        valor_unitario: 60,
        valor_com_desconto: 60,
        valor_total: 120,
      });
    });

    it('vendedor com produtos e preços falhando continua usando valor_unitario + preco_ajustado', async () => {
      erp.produtosOrcamento.mockRejectedValueOnce(new Error('falha consulta produtos'));
      pedidoErp.precos.mockRejectedValueOnce(new Error('falha consulta preços'));

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_CARTEIRA,
          itens: [
            {
              codprod: 500,
              quantidade: 2,
              valor_unitario: 75,
              preco_ajustado: 70,
            },
          ],
        }),
        TOKEN_VENDEDOR,
      ).expect(200);

      expect(prisma.orcamentos.create).toHaveBeenCalledTimes(1);
      expect(res.body.valor_produtos).toBe(150);
      expect(res.body.valor_desconto).toBe(10);
      expect(res.body.valor_com_desconto).toBe(140);
      expect(res.body.valor_total).toBe(140);
      expect(res.body.itens[0]).toMatchObject({
        valor_unitario: 75,
        valor_desconto: 5,
        valor_com_desconto: 70,
        valor_total: 140,
        descricao_resumida: 'PRODUTO 500',
      });
    });
  });

  describe('(f) dados do ERP pela API Gateway', () => {
    it('preço na unidade escolhida, com a negociação do orçamento e o vendedor da sessão', async () => {
      pedidoErp.unidades.mockResolvedValueOnce([
        { codprod: 413, codvol: 'PC', descrvol: 'PECA', fator: 1, multipvlr: 1 },
        { codprod: 413, codvol: 'CX', descrvol: 'CAIXA', fator: 10, multipvlr: 1 },
      ]);
      pedidoErp.precos.mockResolvedValueOnce(new Map([['413|CX', 59.669]]));
      negociacoes.findAtivasPorCodigo.mockResolvedValueOnce(
        new Map([
          [
            343,
            {
              codtipvenda: 343,
              descricao: 'VENDA - 28/42',
              taxajuro: 3,
              tiptaxa: 'U',
              tipjuro: 'I',
              grupoautor: 'V',
              descmax: null,
              vendamax: null,
            },
          ],
        ]),
      );

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_CARTEIRA,
          codtipvenda: 343,
          codparctransp: 13088,
          itens: [{ codprod: 413, quantidade: 2, codvol: 'cx' }],
        }),
        TOKEN_VENDEDOR,
      ).expect(200);

      expect(pedidoErp.precos).toHaveBeenCalledWith(
        { codemp: 1, codparc: CODPARC_CARTEIRA, codvend: CODVEND_VENDEDOR, codtipvenda: 343 },
        [{ codprod: 413, codvol: 'CX', quantidade: 2 }],
      );
      expect(pedidoErp.notaModelo).not.toHaveBeenCalled();
      expect(res.body.itens[0]).toMatchObject({ unidade: 'CX', valor_unitario: 59.67, valor_total: 119.34 });
      expect(res.body.prazo_venda).toBe('VENDA - 28/42');
      expect(negociacoes.exigirAutorizada).toHaveBeenCalledWith(CODPARC_CARTEIRA, 343);
      expect(res.body.transportadora).toBe('TRANSPORTADORA TESTE');
      expect(res.body.codparctransp).toBe(13088);
      expect(res.body.cliente_perfil).toBe('OFICINA');
      expect(res.body.vendedor_nome).toBe(`Vendedor ${CODVEND_VENDEDOR}`);
      expect(res.body.cliente_endereco).toBe(
        'RUA EXEMPLO, Nº 100, Bairro: CENTRO, Cidade: GOIANIA - GO, CEP: 74.000-000',
      );
    });

    it('negociação fora do grupo de autorização do cliente: 400 sem consultar preço nem gravar', async () => {
      negociacoes.exigirAutorizada.mockRejectedValueOnce(
        new BadRequestException('Negociação 563 não autorizada para este cliente (grupo de autorização).'),
      );
      const res = await postOrcamento(
        payloadBase({ codparc: CODPARC_CARTEIRA, codtipvenda: 563, itens: [{ codprod: 413, quantidade: 1 }] }),
        TOKEN_VENDEDOR,
      ).expect(400);
      expect(res.body.error).toMatch(/não autorizada/);
      expect(negociacoes.exigirAutorizada).toHaveBeenCalledWith(CODPARC_CARTEIRA, 563);
      expect(pedidoErp.precos).not.toHaveBeenCalled();
      expect(prisma.orcamentos.create).not.toHaveBeenCalled();
    });

    it('sem negociação usa a da nota modelo; admin sem vendedor usa o vendedor do cliente', async () => {
      await postOrcamento(
        payloadBase({ codparc: CODPARC_CARTEIRA, itens: [{ codprod: 500, quantidade: 1 }] }),
        TOKEN_ADMIN_SEM_VEND,
      ).expect(200);

      expect(pedidoErp.precos).toHaveBeenCalledWith(
        { codemp: 1, codparc: CODPARC_CARTEIRA, codvend: CODVEND_VENDEDOR, codtipvenda: 42 },
        [{ codprod: 500, codvol: 'PC', quantidade: 1 }],
      );
      expect(erp.vendedor).not.toHaveBeenCalled();
    });
  });
});
