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
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { SankhyaService } from '../sankhya/sankhya.service';
import { ProductImageService } from '../product-image/product-image.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { AcessoService } from '../../common/auth/acesso.service';
import type { Sessao } from '../../common/auth/session.decorator';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { PERMISSOES } from '../admin/permissions.catalog';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { fakeClientesErp } from '../order/testing/fake-pedido-erp';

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

  const sankhya = {
    queryFirst: jest.fn(async (sql: string) => {
      if (/from tgfpar p\b/i.test(sql)) {
        const matchParc = /p\.codparc\s*=\s*(\d+)/i.exec(sql);
        const matchVend = /p\.CODVEND\s*=\s*(\d+)/i.exec(sql);
        const codparc = Number(matchParc?.[1] ?? 0);
        const codvend = Number(matchVend?.[1] ?? 0);
        if (codvend === CODVEND_VENDEDOR && codparc === CODPARC_CARTEIRA) {
          return { codparc: CODPARC_CARTEIRA };
        }
      }
      return null;
    }),
  };

  const repo = {
    findClienteOrcamento: jest.fn(async (codparc: number) => ({
      codparc,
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
      codparctransp: null,
      nometransp: null,
    })),
    findPerfilParceiro: jest.fn(async () => 'OFICINA'),
    findVendedorOrcamento: jest.fn(async (codvend: number) => ({
      nome: `Vendedor ${codvend}`,
      email: `vend-${codvend}@exemplo.com`,
    })),
    findCodtabDoCliente: jest.fn<Promise<number | null>, [number?]>(async () => 1),
    findNegociacoesAtivas: jest.fn(async () => []),
    findEnderecosEntrega: jest.fn(async () => []),
    findUnidadesVenda: jest.fn(async ({ codprods }: { codprods: number[] }) =>
      codprods.map((codprod) => ({
        codprod,
        codvol: 'PC',
        padrao: 'S',
        fator: 1,
        divide: 'M',
      })),
    ),
    findProdutosOrcamento: jest.fn(
      async ({
        codprods,
        codtab,
      }: {
        codprods: number[];
        codtab: number | null;
      }) =>
        codprods.map((codprod) => ({
          codprod,
          descrprod: `PECA ${codprod}`,
          compldesc: null,
          referencia: `REF-${codprod}`,
          marca: 'MARCA X',
          codvol: 'PC',
          preco: codtab === null ? null : 100,
          preco_promo: null,
        })),
    ),
    findTransportadoraNome: jest.fn(async () => null),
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
        { provide: ClientesErpService, useValue: fakeClientesErp({ carteira: new Map([[CODPARC_CARTEIRA, CODVEND_VENDEDOR]]) }) },
        { provide: SankhyaRepository, useValue: repo },
        { provide: SankhyaService, useValue: sankhya },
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
    expect(sankhya.queryFirst).not.toHaveBeenCalled();
    expect(repo.findClienteOrcamento).not.toHaveBeenCalled();
    expect(repo.findPerfilParceiro).not.toHaveBeenCalled();
    expect(repo.findVendedorOrcamento).not.toHaveBeenCalled();
    expect(repo.findCodtabDoCliente).not.toHaveBeenCalled();
    expect(repo.findNegociacoesAtivas).not.toHaveBeenCalled();
    expect(repo.findEnderecosEntrega).not.toHaveBeenCalled();
    expect(repo.findUnidadesVenda).not.toHaveBeenCalled();
    expect(repo.findProdutosOrcamento).not.toHaveBeenCalled();
    expect(repo.findTransportadoraNome).not.toHaveBeenCalled();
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
    it('recusa quando findCodtabDoCliente cai no catch (devolve null) mesmo com valor_unitario no corpo', async () => {
      repo.findCodtabDoCliente.mockRejectedValueOnce(new Error('timeout ERP'));

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_EMPRESA,
          itens: [{ codprod: 500, quantidade: 2, valor_unitario: 1.5 }],
        }),
        TOKEN_EMPRESA,
      ).expect(400);

      expect(res.body.error).toBe(
        'Produto 500 sem preço disponível para este cliente.',
      );
      expect(prisma.orcamentos.create).not.toHaveBeenCalled();
    });

    it('recusa quando cliente não tem tabela de preço (findCodtabDoCliente devolve null)', async () => {
      repo.findCodtabDoCliente.mockResolvedValueOnce(null);

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_EMPRESA,
          itens: [{ codprod: 500, quantidade: 2, valor_unitario: 1.5 }],
        }),
        TOKEN_EMPRESA,
      ).expect(400);

      expect(res.body.error).toBe(
        'Produto 500 sem preço disponível para este cliente.',
      );
      expect(prisma.orcamentos.create).not.toHaveBeenCalled();
    });

    it('recusa quando cliente cai na tabela 0 sem preço cadastrado (SNK_PRECO null)', async () => {
      repo.findCodtabDoCliente.mockResolvedValueOnce(0);
      repo.findProdutosOrcamento.mockResolvedValueOnce([
        {
          codprod: 500,
          descrprod: 'PECA 500',
          compldesc: null,
          referencia: 'REF-500',
          marca: 'MARCA X',
          codvol: 'PC',
          preco: null,
          preco_promo: null,
        },
      ]);

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_EMPRESA,
          itens: [{ codprod: 500, quantidade: 2, valor_unitario: 2.5 }],
        }),
        TOKEN_EMPRESA,
      ).expect(400);

      expect(res.body.error).toBe(
        'Produto 500 sem preço disponível para este cliente.',
      );
      expect(prisma.orcamentos.create).not.toHaveBeenCalled();
    });

    it('recusa quando SNK_PRECO devolve null (preco: null) mesmo com codtab válido e valor_unitario no corpo', async () => {
      repo.findProdutosOrcamento.mockResolvedValueOnce([
        {
          codprod: 500,
          descrprod: 'PECA 500',
          compldesc: null,
          referencia: 'REF-500',
          marca: 'MARCA X',
          codvol: 'PC',
          preco: null,
          preco_promo: null,
        },
      ]);

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_EMPRESA,
          itens: [{ codprod: 500, quantidade: 2, valor_unitario: 3.99 }],
        }),
        TOKEN_EMPRESA,
      ).expect(400);

      expect(res.body.error).toBe(
        'Produto 500 sem preço disponível para este cliente.',
      );
      expect(prisma.orcamentos.create).not.toHaveBeenCalled();
    });

    it('recusa quando SNK_PRECO devolve 0 (preco: 0) para conta empresa', async () => {
      repo.findProdutosOrcamento.mockResolvedValueOnce([
        {
          codprod: 500,
          descrprod: 'PECA 500',
          compldesc: null,
          referencia: 'REF-500',
          marca: 'MARCA X',
          codvol: 'PC',
          preco: 0,
          preco_promo: null,
        },
      ]);

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_EMPRESA,
          itens: [{ codprod: 500, quantidade: 2, valor_unitario: 10 }],
        }),
        TOKEN_EMPRESA,
      ).expect(400);

      expect(res.body.error).toBe(
        'Produto 500 sem preço disponível para este cliente.',
      );
      expect(prisma.orcamentos.create).not.toHaveBeenCalled();
    });

    it('recusa quando findProdutosOrcamento falha (cai no catch e vira [])', async () => {
      repo.findProdutosOrcamento.mockRejectedValueOnce(
        new Error('falha consulta produtos'),
      );

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_EMPRESA,
          itens: [{ codprod: 500, quantidade: 2, valor_unitario: 1.5 }],
        }),
        TOKEN_EMPRESA,
      ).expect(400);

      expect(res.body.error).toBe(
        'Produto 500 sem preço disponível para este cliente.',
      );
      expect(prisma.orcamentos.create).not.toHaveBeenCalled();
    });

    it('recusa quando findProdutosOrcamento devolve [] (ou omite um dos itens) sem gravar parcialmente', async () => {
      repo.findProdutosOrcamento.mockResolvedValueOnce([
        {
          codprod: 500,
          descrprod: 'PECA 500',
          compldesc: null,
          referencia: 'REF-500',
          marca: 'MARCA X',
          codvol: 'PC',
          preco: 100,
          preco_promo: null,
        },
      ]);

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_EMPRESA,
          itens: [
            { codprod: 500, quantidade: 1, valor_unitario: 100 },
            { codprod: 501, quantidade: 2, valor_unitario: 1.5 },
          ],
        }),
        TOKEN_EMPRESA,
      ).expect(400);

      expect(res.body.error).toBe(
        'Produto 501 sem preço disponível para este cliente.',
      );
      expect(prisma.orcamentos.create).not.toHaveBeenCalled();
    });

    it('recusa conta empresa sem preço no ERP mesmo quando não envia valor_unitario (não grava R$ 0,00)', async () => {
      repo.findProdutosOrcamento.mockResolvedValueOnce([]);

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_EMPRESA,
          itens: [{ codprod: 500, quantidade: 2 }],
        }),
        TOKEN_EMPRESA,
      ).expect(400);

      expect(res.body.error).toBe(
        'Produto 500 sem preço disponível para este cliente.',
      );
      expect(prisma.orcamentos.create).not.toHaveBeenCalled();
    });

    it('recusa conta admin sem vínculo de vendedor (podeAjustarPreco: false) quando ERP não devolve preço', async () => {
      repo.findProdutosOrcamento.mockResolvedValueOnce([]);

      const res = await postOrcamento(
        payloadBase({
          codparc: CODPARC_CARTEIRA,
          itens: [{ codprod: 500, quantidade: 2, valor_unitario: 1.5 }],
        }),
        TOKEN_ADMIN_SEM_VEND,
      ).expect(400);

      expect(res.body.error).toBe(
        'Produto 500 sem preço disponível para este cliente.',
      );
      expect(prisma.orcamentos.create).not.toHaveBeenCalled();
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
    it('vendedor com SNK_PRECO null continua usando valor_unitario do corpo como fallback', async () => {
      repo.findProdutosOrcamento.mockResolvedValueOnce([
        {
          codprod: 500,
          descrprod: 'PECA 500',
          compldesc: null,
          referencia: 'REF-500',
          marca: 'MARCA X',
          codvol: 'PC',
          preco: null,
          preco_promo: null,
        },
      ]);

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

    it('vendedor com findCodtabDoCliente no catch continua usando valor_unitario do corpo como fallback', async () => {
      repo.findCodtabDoCliente.mockRejectedValueOnce(new Error('timeout ERP'));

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

    it('vendedor com findProdutosOrcamento no catch continua usando valor_unitario + preco_ajustado', async () => {
      repo.findProdutosOrcamento.mockRejectedValueOnce(
        new Error('falha consulta produtos'),
      );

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
      });
    });
  });
});
