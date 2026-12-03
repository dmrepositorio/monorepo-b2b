import 'reflect-metadata';
import {
  BadRequestException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PublicCatalogController } from './public-catalog.controller';
import { PublicCatalogService } from './public-catalog.service';
import { ProductController } from '../product/product.controller';
import { ProductService } from '../product/product.service';
import { AcessoService } from '../../common/auth/acesso.service';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaService } from '../sankhya/sankhya.service';
import { PERMISSOES } from '../admin/permissions.catalog';

const API_KEY = 'chave-de-teste-b2b-24';
const CHAVES_SALDO = new Set([
  'disponivel',
  'estoque',
  'reservado',
  'estoque_por_local',
]);

function coletarChavesProibidas(
  valor: unknown,
  proibidas: Set<string>,
  caminho = '$',
): string[] {
  if (Array.isArray(valor)) {
    return valor.flatMap((item, idx) =>
      coletarChavesProibidas(item, proibidas, `${caminho}[${idx}]`),
    );
  }
  if (valor && typeof valor === 'object') {
    const encontradas: string[] = [];
    for (const chave of Object.keys(valor as Record<string, unknown>)) {
      const proximo = `${caminho}.${chave}`;
      if (proibidas.has(chave)) {
        encontradas.push(proximo);
      }
      encontradas.push(
        ...coletarChavesProibidas(
          (valor as Record<string, unknown>)[chave],
          proibidas,
          proximo,
        ),
      );
    }
    return encontradas;
  }
  return [];
}

function criarProdutoBuscaFicticio(overrides: Record<string, unknown> = {}) {
  return {
    codprod: 1,
    descrprod: 'FILTRO DE OLEO FICTICIO',
    referencia: 'FO-100',
    marca: 'MARCA DEMO',
    unidade: 'UN',
    disponivel: 24,
    preco: 89.9,
    preco_original: 109.9,
    agrupamento_minimo: 2,
    imagem: 'https://cdn.teste.local/produtos/1.jpg',
    unidades: [
      {
        codvol: 'UN',
        descricao: 'UNIDADE',
        fator: 1,
        multiplicador: 1,
        passo: 2,
        padrao: true,
        disponivel: 24,
      },
      {
        codvol: 'CX',
        descricao: 'CAIXA COM 6',
        fator: 6,
        multiplicador: 0.95,
        passo: 1,
        padrao: false,
        disponivel: 4,
      },
    ],
    ...overrides,
  };
}

function criarProdutoDetalheFicticio() {
  return {
    ...criarProdutoBuscaFicticio(),
    codtab: 12,
    imagens: [
      'https://cdn.teste.local/produtos/1.jpg',
      'https://cdn.teste.local/produtos/1-lado.jpg',
    ],
    complemento: 'APLICACAO FICTICIA',
    ncm: '84212300',
    caracteristicas: 'ELEMENTO FILTRANTE DEMO',
    dimensoes: {
      altura_mm: 95,
      largura_mm: 76,
      espessura_mm: 76,
      peso_bruto_kg: 0.42,
      peso_liquido_kg: 0.38,
    },
    grupo: {
      codigo: 10,
      descricao: 'FILTROS',
    },
    estoque_por_local: [
      {
        codemp: 1,
        empresa: 'MATRIZ DEMO',
        codlocal: 100,
        local: 'EXPEDICAO',
        estoque: 30,
        reservado: 6,
        disponivel: 24,
        atualizado_em: '2026-01-10T10:00:00.000Z',
      },
    ],
  };
}

function criarSimilarFicticio() {
  return criarProdutoBuscaFicticio({
    codprod: 2,
    descrprod: 'FILTRO DE OLEO SIMILAR FICTICIO',
    referencia: 'FO-101',
    disponivel: 10,
    preco: 79.5,
    preco_original: null,
    agrupamento_minimo: null,
    imagem: 'https://cdn.teste.local/produtos/2.jpg',
    unidades: [
      {
        codvol: 'UN',
        descricao: 'UNIDADE',
        fator: 1,
        multiplicador: 1,
        passo: 1,
        padrao: true,
        disponivel: 10,
      },
    ],
  });
}

function criarValidationPipe() {
  return new ValidationPipe({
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
  });
}

describe('B2B-24 — PublicCatalogService (unitário)', () => {
  const productService = {
    search: jest.fn(),
    findOne: jest.fn(),
    findSimilares: jest.fn(),
  };

  let service: PublicCatalogService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new PublicCatalogService(
      productService as unknown as ProductService,
    );

    productService.search.mockResolvedValue({
      codtab: 12,
      proximo: 50,
      produtos: [criarProdutoBuscaFicticio()],
    });
    productService.findOne.mockResolvedValue(criarProdutoDetalheFicticio());
    productService.findSimilares.mockResolvedValue({
      produtos: [criarSimilarFicticio()],
    });
  });

  it('search remove saldo e preço em todos os níveis e preserva os demais campos', async () => {
    const resultado = await service.search({ termo: 'filtro', codemp: 1 });

    expect(productService.search).toHaveBeenCalledWith(
      expect.objectContaining({ termo: 'filtro', codemp: 1, semPreco: true }),
    );
    expect(coletarChavesProibidas(resultado, CHAVES_SALDO)).toEqual([]);
    expect(Object.prototype.hasOwnProperty.call(resultado, 'codtab')).toBe(
      false,
    );
    expect(resultado.proximo).toBe(50);
    expect(resultado.produtos).toHaveLength(1);

    const item = resultado.produtos[0];
    expect(item).not.toHaveProperty('disponivel');
    expect(item).not.toHaveProperty('estoque');
    expect(item).not.toHaveProperty('reservado');
    expect(item).not.toHaveProperty('estoque_por_local');
    expect(item).not.toHaveProperty('preco');
    expect(item).not.toHaveProperty('preco_original');
    expect(Object.prototype.hasOwnProperty.call(item, 'disponivel')).toBe(
      false,
    );
    expect(item).toMatchObject({
      codprod: 1,
      descrprod: 'FILTRO DE OLEO FICTICIO',
      imagem: 'https://cdn.teste.local/produtos/1.jpg',
      agrupamento_minimo: 2,
    });
    expect(item.unidades).toEqual([
      {
        codvol: 'UN',
        descricao: 'UNIDADE',
        fator: 1,
        multiplicador: 1,
        passo: 2,
        padrao: true,
      },
      {
        codvol: 'CX',
        descricao: 'CAIXA COM 6',
        fator: 6,
        multiplicador: 0.95,
        passo: 1,
        padrao: false,
      },
    ]);
    for (const unidade of item.unidades ?? []) {
      expect(Object.prototype.hasOwnProperty.call(unidade, 'disponivel')).toBe(
        false,
      );
    }
  });

  it('findOne remove disponivel, unidades[].disponivel, estoque_por_local e preços', async () => {
    const resultado = await service.findOne({ codprod: 1, codemp: 1 });

    expect(productService.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ codprod: 1, codemp: 1, semPreco: true }),
    );
    expect(coletarChavesProibidas(resultado, CHAVES_SALDO)).toEqual([]);
    expect(Object.prototype.hasOwnProperty.call(resultado, 'codtab')).toBe(
      false,
    );
    expect(Object.prototype.hasOwnProperty.call(resultado, 'preco')).toBe(
      false,
    );
    expect(
      Object.prototype.hasOwnProperty.call(resultado, 'preco_original'),
    ).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(resultado, 'disponivel')).toBe(
      false,
    );
    expect(
      Object.prototype.hasOwnProperty.call(resultado, 'estoque_por_local'),
    ).toBe(false);
    expect(resultado).toMatchObject({
      codprod: 1,
      descrprod: 'FILTRO DE OLEO FICTICIO',
      imagem: 'https://cdn.teste.local/produtos/1.jpg',
      agrupamento_minimo: 2,
      ncm: '84212300',
      grupo: { codigo: 10, descricao: 'FILTROS' },
    });
    expect(resultado.unidades).toEqual([
      {
        codvol: 'UN',
        descricao: 'UNIDADE',
        fator: 1,
        multiplicador: 1,
        passo: 2,
        padrao: true,
      },
      {
        codvol: 'CX',
        descricao: 'CAIXA COM 6',
        fator: 6,
        multiplicador: 0.95,
        passo: 1,
        padrao: false,
      },
    ]);
  });

  it('findSimilares remove saldo e preço de todos os similares e preserva dados de vitrine', async () => {
    const resultado = await service.findSimilares({ codprod: 1, codemp: 1 });

    expect(productService.findSimilares).toHaveBeenCalledWith(
      expect.objectContaining({ codprod: 1, codemp: 1, semPreco: true }),
    );
    expect(coletarChavesProibidas(resultado, CHAVES_SALDO)).toEqual([]);
    expect(resultado.produtos).toHaveLength(1);

    const similar = resultado.produtos[0];
    expect(similar).not.toHaveProperty('disponivel');
    expect(similar).not.toHaveProperty('estoque');
    expect(similar).not.toHaveProperty('reservado');
    expect(similar).not.toHaveProperty('estoque_por_local');
    expect(similar).not.toHaveProperty('preco');
    expect(similar).not.toHaveProperty('preco_original');
    expect(similar).toMatchObject({
      codprod: 2,
      descrprod: 'FILTRO DE OLEO SIMILAR FICTICIO',
      imagem: 'https://cdn.teste.local/produtos/2.jpg',
      agrupamento_minimo: null,
    });
    expect(similar.unidades).toEqual([
      {
        codvol: 'UN',
        descricao: 'UNIDADE',
        fator: 1,
        multiplicador: 1,
        passo: 1,
        padrao: true,
      },
    ]);
  });

  it('remove chaves de saldo mesmo quando zeradas ou quando estoque/reservado aparecem no item', async () => {
    productService.search.mockResolvedValueOnce({
      codtab: 0,
      proximo: null,
      produtos: [
        criarProdutoBuscaFicticio({
          disponivel: 0,
          estoque: 0,
          reservado: 0,
          estoque_por_local: [],
          unidades: [
            {
              codvol: 'UN',
              descricao: 'UNIDADE',
              fator: 1,
              multiplicador: 1,
              passo: 1,
              padrao: true,
              disponivel: 0,
              estoque: 0,
              reservado: 0,
            },
          ],
        }),
      ],
    });

    const resultado = await service.search({ codemp: 1 });
    expect(coletarChavesProibidas(resultado, CHAVES_SALDO)).toEqual([]);
    expect(resultado.produtos[0].unidades).toEqual([
      {
        codvol: 'UN',
        descricao: 'UNIDADE',
        fator: 1,
        multiplicador: 1,
        passo: 1,
        padrao: true,
      },
    ]);
  });
});

describe('B2B-24 — Rotas públicas sem saldo (HTTP/Supertest) e regressão autenticada', () => {
  let app: INestApplication;
  const origEnvCodemp = process.env.EMPRESA_PADRAO_CODEMP;

  const TOKEN_VALIDO = 'tok-usuario-catalogo-b2b-24';

  const productService = {
    search: jest.fn(),
    findOne: jest.fn(),
    findSimilares: jest.fn(),
    findCodigosSimilares: jest.fn(),
    promocoes: jest.fn(),
  };

  const sankhya = {
    queryFirst: jest.fn(),
  };

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      if (token !== TOKEN_VALIDO) return null;
      return {
        sid: 'sid-b2b-24',
        userId: 101,
        codvend: 201,
        codemp: 1,
      };
    }),
  };

  const prisma = {
    users: {
      findUnique: jest.fn(async ({ where }: { where: { id: number } }) => {
        if (where.id !== 101) return null;
        return {
          id: BigInt(101),
          name: 'Empresa Teste',
          email: 'empresa@teste.local',
          role: 'empresa',
          released: true,
          permissions: [{ permission: PERMISSOES.CATALOGO_VER }],
          user_integrations: [
            {
              type: 'company',
              seller_code: 201,
              erp_sync_id: '5001',
              meta: null,
            },
          ],
        };
      }),
    },
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    delete process.env.EMPRESA_PADRAO_CODEMP;

    const modulo = await Test.createTestingModule({
      controllers: [PublicCatalogController, ProductController],
      providers: [
        PublicCatalogService,
        AcessoService,
        { provide: ProductService, useValue: productService },
        { provide: SankhyaService, useValue: sankhya },
        { provide: TokenService, useValue: tokens },
        { provide: PrismaService, useValue: prisma },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(criarValidationPipe());
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    productService.search.mockResolvedValue({
      codtab: 12,
      proximo: 50,
      produtos: [criarProdutoBuscaFicticio()],
    });
    productService.findOne.mockResolvedValue(criarProdutoDetalheFicticio());
    productService.findSimilares.mockResolvedValue({
      produtos: [criarSimilarFicticio()],
    });
  });

  afterAll(async () => {
    if (origEnvCodemp === undefined) {
      delete process.env.EMPRESA_PADRAO_CODEMP;
    } else {
      process.env.EMPRESA_PADRAO_CODEMP = origEnvCodemp;
    }
    await app.close();
  });

  describe('Sem token (apenas X-API-KEY)', () => {
    it.each([
      ['GET /public/products', '/public/products'],
      ['GET /public/products/1', '/public/products/1'],
      ['GET /public/products/1/similares', '/public/products/1/similares'],
    ])('%s responde 200 sem saldo e sem preço', async (_label, path) => {
      const res = await request(app.getHttpServer())
        .get(path)
        .set('X-API-KEY', API_KEY);

      expect(res.status).toBe(200);
      expect(coletarChavesProibidas(res.body.data, CHAVES_SALDO)).toEqual([]);
      expect(res.body.data).not.toHaveProperty('codtab');

      const itens = Array.isArray(res.body.data.produtos)
        ? res.body.data.produtos
        : [res.body.data];
      expect(itens.length).toBeGreaterThan(0);
      for (const item of itens) {
        expect(item).not.toHaveProperty('preco');
        expect(item).not.toHaveProperty('preco_original');
        expect(item).not.toHaveProperty('disponivel');
        expect(item).not.toHaveProperty('estoque_por_local');
        for (const unidade of item.unidades) {
          expect(unidade).not.toHaveProperty('disponivel');
          expect(unidade).toHaveProperty('codvol');
        }
      }
    });
  });

  describe('Com X-API-KEY + Bearer de usuário com CATALOGO_VER', () => {
    it.each([
      ['GET /public/products', '/public/products'],
      ['GET /public/products/1', '/public/products/1'],
      ['GET /public/products/1/similares', '/public/products/1/similares'],
    ])(
      '%s também responde 200 sem saldo e sem preço',
      async (_label, path) => {
        const res = await request(app.getHttpServer())
          .get(path)
          .set('X-API-KEY', API_KEY)
          .set('Authorization', `Bearer ${TOKEN_VALIDO}`);

        expect(res.status).toBe(200);
        expect(coletarChavesProibidas(res.body.data, CHAVES_SALDO)).toEqual([]);
        expect(res.body.data).not.toHaveProperty('codtab');

        const itens = Array.isArray(res.body.data.produtos)
          ? res.body.data.produtos
          : [res.body.data];
        expect(itens.length).toBeGreaterThan(0);
        for (const item of itens) {
          expect(item).not.toHaveProperty('preco');
          expect(item).not.toHaveProperty('preco_original');
          expect(item).not.toHaveProperty('disponivel');
          expect(item).not.toHaveProperty('estoque_por_local');
          for (const unidade of item.unidades) {
            expect(unidade).not.toHaveProperty('disponivel');
          }
        }
      },
    );
  });

  describe('Regressão: rotas autenticadas (/products*) preservam saldo', () => {
    it('GET /products com Bearer válido continua devolvendo disponivel e unidades[].disponivel', async () => {
      const res = await request(app.getHttpServer())
        .get('/products')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${TOKEN_VALIDO}`);

      expect(res.status).toBe(200);
      expect(res.body.data.produtos[0].disponivel).toBe(24);
      expect(res.body.data.produtos[0].unidades[0].disponivel).toBe(24);
      expect(res.body.data.produtos[0].unidades[1].disponivel).toBe(4);
      expect(res.body.data.produtos[0].preco).toBe(89.9);
    });

    it('GET /products/1 com Bearer válido continua devolvendo disponivel, unidades[].disponivel e estoque_por_local', async () => {
      const res = await request(app.getHttpServer())
        .get('/products/1')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${TOKEN_VALIDO}`);

      expect(res.status).toBe(200);
      expect(res.body.data.disponivel).toBe(24);
      expect(res.body.data.unidades[0].disponivel).toBe(24);
      expect(res.body.data.estoque_por_local).toEqual([
        expect.objectContaining({
          codemp: 1,
          codlocal: 100,
          estoque: 30,
          reservado: 6,
          disponivel: 24,
        }),
      ]);
    });

    it('GET /products/1/similares com Bearer válido continua devolvendo disponivel e unidades[].disponivel', async () => {
      const res = await request(app.getHttpServer())
        .get('/products/1/similares')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${TOKEN_VALIDO}`);

      expect(res.status).toBe(200);
      expect(res.body.data.produtos[0].disponivel).toBe(10);
      expect(res.body.data.produtos[0].unidades[0].disponivel).toBe(10);
    });
  });
});
