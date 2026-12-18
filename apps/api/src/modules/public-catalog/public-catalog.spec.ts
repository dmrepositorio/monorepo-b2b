import 'reflect-metadata';
import {
  BadRequestException,
  GatewayTimeoutException,
  INestApplication,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PublicCatalogController } from './public-catalog.controller';
import { PublicCatalogService } from './public-catalog.service';
import { ProductController } from '../product/product.controller';
import { ProductService } from '../product/product.service';
import { ProductImageService } from '../product-image/product-image.service';
import { AcessoService } from '../../common/auth/acesso.service';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { SankhyaService } from '../sankhya/sankhya.service';
import { PERMISSOES } from '../admin/permissions.catalog';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { fakeClientesErp } from '../order/testing/fake-pedido-erp';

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
        { provide: ClientesErpService, useValue: fakeClientesErp({}) },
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

describe('B2B-36 — PublicCatalogService.search: cache curto, semSaldo e timeout', () => {
  const MENSAGEM_TIMEOUT =
    'O ERP demorou demais para responder. Tente novamente em instantes.';
  const CINCO_MINUTOS = 5 * 60 * 1000;
  const UMA_HORA = 60 * 60 * 1000;
  const CHAVES_PROIBIDAS = new Set([
    ...CHAVES_SALDO,
    'preco',
    'preco_original',
    'codtab',
  ]);

  let warn: jest.SpyInstance;

  function montar() {
    const productService = {
      search: jest.fn().mockResolvedValue({
        codtab: 12,
        proximo: 50,
        produtos: [
          criarProdutoBuscaFicticio({
            unidades: [
              {
                codvol: 'UN',
                descricao: 'UNIDADE',
                fator: 1,
                multiplicador: 1,
                passo: 2,
                padrao: true,
                preco: 89.9,
                preco_original: 109.9,
                disponivel: 24,
              },
            ],
          }),
        ],
      }),
      findOne: jest.fn(),
      findSimilares: jest.fn(),
    };
    const service = new PublicCatalogService(
      productService as unknown as ProductService,
    );
    return { productService, service };
  }

  beforeEach(() => {
    warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('1ª chamada consulta o ERP com semPreco e semSaldo; 2ª igual volta do cache sem preço/saldo', async () => {
    const { productService, service } = montar();

    const primeira = await service.search({ codemp: 1, limit: 40 });
    const segunda = await service.search({ codemp: 1, limit: 40 });

    expect(productService.search).toHaveBeenCalledTimes(1);
    expect(productService.search).toHaveBeenCalledWith(
      expect.objectContaining({
        codemp: 1,
        limit: 40,
        semPreco: true,
        semSaldo: true,
      }),
    );
    expect(segunda).toEqual(primeira);
    expect(coletarChavesProibidas(segunda, CHAVES_PROIBIDAS)).toEqual([]);
  });

  it('normaliza equivalências na chave e isola parâmetros distintos sem colisão', async () => {
    const { productService, service } = montar();
    productService.search.mockImplementation(async (p: any) => ({
      codtab: 0,
      proximo: null,
      produtos: [
        criarProdutoBuscaFicticio({
          codprod: 100,
          descrprod: `${p.codemp}|${p.termo ?? ''}|${p.codgrupoprod ?? ''}|${Boolean(p.promocao)}|${p.depoisDe ?? ''}|${p.limit ?? 40}`,
        }),
      ],
    }));

    // Equivalentes caem na mesma chave.
    const a = await service.search({ termo: 'filtro' });
    const aNorm = await service.search({
      termo: '  FILTRO  ',
      codemp: 1,
      promocao: false,
      limit: 40,
    });
    expect(aNorm).toEqual(a);
    expect(productService.search).toHaveBeenCalledTimes(1);

    // Parâmetros distintos e termos com delimitador '|' não colidem.
    const b = await service.search({ termo: 'a|1' });
    const c = await service.search({ termo: 'a', codgrupoprod: 1 });
    const d = await service.search({ promocao: true });
    const e = await service.search({ depoisDe: 50, limit: 20 });

    expect(productService.search).toHaveBeenCalledTimes(5);
    expect(
      new Set([a, b, c, d, e].map((r) => r.produtos[0].descrprod)).size,
    ).toBe(5);
  });

  it('duas chamadas simultâneas a frio compartilham a mesma Promise (1 chamada ao ERP)', async () => {
    const { productService, service } = montar();
    let soltar!: (v: unknown) => void;
    productService.search.mockReturnValueOnce(
      new Promise((r) => {
        soltar = r;
      }),
    );

    const p1 = service.search({ codemp: 1, limit: 40 });
    const p2 = service.search({ codemp: 1, limit: 40 });
    expect(productService.search).toHaveBeenCalledTimes(1);

    soltar({
      codtab: 0,
      proximo: 99,
      produtos: [criarProdutoBuscaFicticio()],
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(r2);
    expect(r1.proximo).toBe(99);
    expect(coletarChavesProibidas(r1, CHAVES_PROIBIDAS)).toEqual([]);
    expect(productService.search).toHaveBeenCalledTimes(1);
    expect((service as any).pending.size).toBe(0);
  });

  it('expira após o TTL curto de 5 minutos e consulta novamente', async () => {
    jest.useFakeTimers();
    const { productService, service } = montar();

    await service.search({ codemp: 1 });
    jest.advanceTimersByTime(CINCO_MINUTOS - 1);
    await service.search({ codemp: 1 });
    expect(productService.search).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(2);
    await service.search({ codemp: 1 });
    expect(productService.search).toHaveBeenCalledTimes(2);
  });

  it('timeout do ERP a frio NÃO entra no cache, limpa pending e a chamada seguinte tenta de novo', async () => {
    const { productService, service } = montar();
    let rejeitar!: (err: unknown) => void;
    productService.search.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejeitar = reject;
      }),
    );

    const p1 = service.search({ codemp: 1 });
    const p2 = service.search({ codemp: 1 });
    rejeitar(new GatewayTimeoutException(MENSAGEM_TIMEOUT));

    await expect(p1).rejects.toThrow(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );
    await expect(p2).rejects.toThrow(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );
    expect((service as any).cache.size).toBe(0);
    expect((service as any).pending.size).toBe(0);

    // Próxima chamada consegue consultar normalmente.
    const recuperado = await service.search({ codemp: 1 });
    expect(recuperado.produtos).toHaveLength(1);
    expect(productService.search).toHaveBeenCalledTimes(2);
  });

  it('timeout com cache vencido dentro de 1h serve o vencido sem logar termo e sem renovar prazo', async () => {
    jest.useFakeTimers();
    const { productService, service } = montar();

    const inicial = await service.search({ termo: 'cpf-12345678900' });
    jest.advanceTimersByTime(CINCO_MINUTOS + 1);

    productService.search.mockRejectedValueOnce(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );

    const vencido = await service.search({ termo: 'cpf-12345678900' });
    expect(vencido).toEqual(inicial);
    expect(coletarChavesProibidas(vencido, CHAVES_PROIBIDAS)).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('cache vencido');
    expect(warn.mock.calls[0][0]).not.toContain('cpf-12345678900');

    // Não renovou prazo: a próxima chamada tenta o ERP de novo.
    await service.search({ termo: 'cpf-12345678900' });
    expect(productService.search).toHaveBeenCalledTimes(3);
  });

  it('cache vencido há mais de 1h é descartado e o timeout sobe normalmente', async () => {
    jest.useFakeTimers();
    const { productService, service } = montar();

    await service.search({ codemp: 1 });
    jest.advanceTimersByTime(UMA_HORA + 1);

    productService.search.mockRejectedValueOnce(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );

    await expect(service.search({ codemp: 1 })).rejects.toThrow(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );
    expect((service as any).cache.size).toBe(0);
  });

  it('erro 4xx não serve cache vencido', async () => {
    jest.useFakeTimers();
    const { productService, service } = montar();

    await service.search({ codemp: 1 });
    jest.advanceTimersByTime(CINCO_MINUTOS + 1);

    productService.search.mockRejectedValueOnce(
      new BadRequestException('Parâmetro numérico inválido'),
    );

    await expect(service.search({ codemp: 1 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('respeita limite máximo de 200 chaves com LRU sem estender o TTL', async () => {
    jest.useFakeTimers();
    const { productService, service } = montar();

    for (let i = 1; i <= 200; i++) {
      await service.search({ termo: `busca-${i}` });
    }
    expect((service as any).cache.size).toBe(200);
    expect(productService.search).toHaveBeenCalledTimes(200);

    // Aquece busca-1 após 4min (ainda dentro do TTL de 5min).
    jest.advanceTimersByTime(4 * 60 * 1000);
    await service.search({ termo: 'busca-1' });
    expect(productService.search).toHaveBeenCalledTimes(200);

    // 201ª chave descarta busca-2 (menos recente), mantendo busca-1.
    await service.search({ termo: 'busca-201' });
    expect((service as any).cache.size).toBe(200);
    expect(productService.search).toHaveBeenCalledTimes(201);

    await service.search({ termo: 'busca-1' });
    expect(productService.search).toHaveBeenCalledTimes(201);

    await service.search({ termo: 'busca-2' });
    expect(productService.search).toHaveBeenCalledTimes(202);

    // Após mais 1min + 1ms (5min+ do at original), busca-1 expira mesmo tendo sido lida aos 4min.
    jest.advanceTimersByTime(60 * 1000 + 1);
    await service.search({ termo: 'busca-1' });
    expect(productService.search).toHaveBeenCalledTimes(203);
  });

  it('integração com ProductService + SankhyaRepository: catálogo público omite TGFEST/TGFLOC/SNK_PRECO do SQL e autenticado preserva', async () => {
    const sqls: string[] = [];
    const sankhya = {
      query: jest.fn(async (sql: string) => {
        sqls.push(sql);
        if (sql.includes('from TGFVOA')) {
          return [
            {
              codprod: 1,
              codvol: 'UN',
              descrvol: 'UNIDADE',
              fator: 1,
              multipvlr: 1,
            },
          ];
        }
        return [
          {
            codprod: 1,
            descrprod: 'FILTRO PUBLICO',
            referencia: 'FP-1',
            marca: 'MARCA',
            codvol: 'UN',
            agrupmin: 1,
            impoe_agrup: 'N',
            disponivel: null,
            preco: null,
            preco_promo: null,
          },
        ];
      }),
      queryFirst: jest.fn(async () => ({ codtab: 0 })),
    };
    const imagens = {
      capas: jest.fn(async () => new Map([[1, 'https://cdn.local/1.png']])),
      galeria: jest.fn(async () => []),
    };

    const repo = new SankhyaRepository(sankhya as unknown as SankhyaService);
    const productSvc = new ProductService(
      repo,
      imagens as unknown as ProductImageService,
    );
    const publicSvc = new PublicCatalogService(productSvc);

    const resPublico = await publicSvc.search({ codemp: 1, limit: 40 });
    const sqlBuscaPublica = sqls[0];

    expect(sqlBuscaPublica).not.toMatch(/\bTGFEST\b/i);
    expect(sqlBuscaPublica).not.toMatch(/\bTGFLOC\b/i);
    expect(sqlBuscaPublica).not.toMatch(/\bTSIEMP\b/i);
    expect(sqlBuscaPublica).not.toMatch(/\bSNK_PRECO\b/i);
    expect(sqlBuscaPublica).not.toMatch(/\bFC_GET_VLR_PROMO\b/i);
    expect(coletarChavesProibidas(resPublico, CHAVES_PROIBIDAS)).toEqual([]);
    expect(resPublico.produtos[0].unidades).toEqual([
      {
        codvol: 'UN',
        descricao: 'UNIDADE',
        fator: 1,
        multiplicador: 1,
        passo: 1,
        padrao: true,
      },
    ]);

    // Regressão: busca autenticada continua consultando TGFEST/TGFLOC e SNK_PRECO.
    sqls.length = 0;
    await productSvc.search({ codemp: 1, limit: 40 });
    const sqlBuscaAutenticada = sqls[0];
    expect(sqlBuscaAutenticada).toMatch(/\bTGFEST\b/i);
    expect(sqlBuscaAutenticada).toMatch(/\bTGFLOC\b/i);
    expect(sqlBuscaAutenticada).toMatch(/\bSNK_PRECO\b/i);
  });
});

describe('B2B-36 — GET /public/products (HTTP/Supertest): timeout do ERP retorna 504 amigável', () => {
  const MENSAGEM_TIMEOUT =
    'O ERP demorou demais para responder. Tente novamente em instantes.';
  let app: INestApplication;
  const productService = {
    search: jest.fn(),
    findOne: jest.fn(),
    findSimilares: jest.fn(),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    const modulo = await Test.createTestingModule({
      controllers: [PublicCatalogController],
      providers: [
        PublicCatalogService,
        { provide: ProductService, useValue: productService },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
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
    (app.get(PublicCatalogService) as any).cache.clear();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('sem cache e ERP lento: retorna 504 amigável e não corrompe o cache para a requisição seguinte', async () => {
    productService.search
      .mockRejectedValueOnce(new GatewayTimeoutException(MENSAGEM_TIMEOUT))
      .mockResolvedValueOnce({
        codtab: 12,
        proximo: 50,
        produtos: [criarProdutoBuscaFicticio()],
      });

    const res504 = await request(app.getHttpServer())
      .get('/public/products?limit=40')
      .set('X-API-KEY', API_KEY);

    expect(res504.status).toBe(504);
    expect(res504.body).toEqual({
      status: 'exception',
      trace_id: expect.any(String),
      show: false,
      error: MENSAGEM_TIMEOUT,
    });

    // Após recuperação do ERP, a requisição seguinte responde 200 sem preço/saldo e popula o cache.
    const res200 = await request(app.getHttpServer())
      .get('/public/products?limit=40')
      .set('X-API-KEY', API_KEY);

    expect(res200.status).toBe(200);
    expect(res200.body.data.produtos).toHaveLength(1);
    expect(coletarChavesProibidas(res200.body.data, CHAVES_SALDO)).toEqual([]);
    expect(res200.body.data.produtos[0]).not.toHaveProperty('preco');
    expect(productService.search).toHaveBeenCalledTimes(2);

    // 3ª chamada idêntica vem do cache (não bate no ERP).
    const resCache = await request(app.getHttpServer())
      .get('/public/products?limit=40')
      .set('X-API-KEY', API_KEY);

    expect(resCache.status).toBe(200);
    expect(resCache.body.data).toEqual(res200.body.data);
    expect(productService.search).toHaveBeenCalledTimes(2);
  });
});

describe('B2B-40 — PublicCatalogService.findOne: semSaldo, cache por (codprod, codemp) e fallback stale', () => {
  const MENSAGEM_TIMEOUT =
    'O ERP demorou demais para responder. Tente novamente em instantes.';
  const MENSAGEM_INDISPONIVEL =
    'O ERP está temporariamente indisponível. Tente novamente em instantes.';
  const QUINZE_MINUTOS = 15 * 60 * 1000;
  const UMA_HORA = 60 * 60 * 1000;
  const CHAVES_PROIBIDAS = new Set([
    ...CHAVES_SALDO,
    'preco',
    'preco_original',
    'codtab',
  ]);

  let warn: jest.SpyInstance;

  function montar() {
    const productService = {
      search: jest.fn().mockResolvedValue({
        codtab: 12,
        proximo: 50,
        produtos: [criarProdutoBuscaFicticio()],
      }),
      findOne: jest.fn().mockImplementation(async (p: { codprod: number; codemp: number }) => ({
        ...criarProdutoDetalheFicticio(),
        codprod: p.codprod,
        descrprod: `PRODUTO ${p.codprod} EMP ${p.codemp}`,
        unidades: [
          {
            codvol: 'UN',
            descricao: 'UNIDADE',
            fator: 1,
            multiplicador: 1,
            passo: 2,
            padrao: true,
            preco: 89.9,
            preco_original: 109.9,
            disponivel: 24,
          },
        ],
      })),
      findSimilares: jest.fn(),
    };
    const service = new PublicCatalogService(
      productService as unknown as ProductService,
    );
    return { productService, service };
  }

  beforeEach(() => {
    warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('1ª chamada consulta o ERP com semPreco e semSaldo; 2ª igual volta do cache sem preço/saldo', async () => {
    const { productService, service } = montar();

    const primeira = await service.findOne({ codprod: 1, codemp: 1 });
    const segunda = await service.findOne({ codprod: 1, codemp: 1 });

    expect(productService.findOne).toHaveBeenCalledTimes(1);
    expect(productService.findOne).toHaveBeenCalledWith({
      codprod: 1,
      codemp: 1,
      semPreco: true,
      semSaldo: true,
    });
    expect(segunda).toEqual(primeira);
    expect(coletarChavesProibidas(segunda, CHAVES_PROIBIDAS)).toEqual([]);
  });

  it('isola chaves por (codprod, codemp), normaliza codemp padrão e não interfere no cache de search()', async () => {
    const { productService, service } = montar();

    const padrao = await service.findOne({ codprod: 10 });
    const explicito = await service.findOne({ codprod: 10, codemp: 1 });
    expect(explicito).toEqual(padrao);
    expect(productService.findOne).toHaveBeenCalledTimes(1);

    const outraFilial = await service.findOne({ codprod: 10, codemp: 4 });
    const outroProduto = await service.findOne({ codprod: 20, codemp: 1 });
    expect(productService.findOne).toHaveBeenCalledTimes(3);
    expect(
      new Set([padrao, outraFilial, outroProduto].map((p) => p.descrprod)).size,
    ).toBe(3);

    // Cache de search() permanece completamente separado do cache de findOne().
    await service.search({ codemp: 1 });
    expect((service as any).cache.size).toBe(1);
    expect((service as any).detalheCache.size).toBe(3);

    await service.search({ codemp: 1 });
    await service.findOne({ codprod: 10, codemp: 1 });
    expect(productService.search).toHaveBeenCalledTimes(1);
    expect(productService.findOne).toHaveBeenCalledTimes(3);
  });

  it('chamadas concorrentes ao mesmo (codprod, codemp) compartilham uma única Promise (1 ida ao ERP)', async () => {
    const { productService, service } = montar();
    let soltar!: (v: unknown) => void;
    productService.findOne.mockReturnValueOnce(
      new Promise((r) => {
        soltar = r;
      }),
    );

    const p1 = service.findOne({ codprod: 42, codemp: 1 });
    const p2 = service.findOne({ codprod: 42, codemp: 1 });
    expect(productService.findOne).toHaveBeenCalledTimes(1);

    soltar({
      ...criarProdutoDetalheFicticio(),
      codprod: 42,
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(r2);
    expect(r1.codprod).toBe(42);
    expect(coletarChavesProibidas(r1, CHAVES_PROIBIDAS)).toEqual([]);
    expect(productService.findOne).toHaveBeenCalledTimes(1);
    expect((service as any).detalhePending.size).toBe(0);
  });

  it('expira após o TTL de 15 minutos e consulta o ERP novamente', async () => {
    jest.useFakeTimers();
    const { productService, service } = montar();

    await service.findOne({ codprod: 1, codemp: 1 });
    jest.advanceTimersByTime(QUINZE_MINUTOS - 1);
    await service.findOne({ codprod: 1, codemp: 1 });
    expect(productService.findOne).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(2);
    await service.findOne({ codprod: 1, codemp: 1 });
    expect(productService.findOne).toHaveBeenCalledTimes(2);
  });

  it('timeout, indisponibilidade (503) e 404 a frio NÃO entram em cache e limpam pending', async () => {
    const { productService, service } = montar();

    // Timeout concorrente a frio.
    let rejeitar!: (err: unknown) => void;
    productService.findOne.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejeitar = reject;
      }),
    );
    const p1 = service.findOne({ codprod: 7, codemp: 1 });
    const p2 = service.findOne({ codprod: 7, codemp: 1 });
    rejeitar(new GatewayTimeoutException(MENSAGEM_TIMEOUT));

    await expect(p1).rejects.toThrow(new GatewayTimeoutException(MENSAGEM_TIMEOUT));
    await expect(p2).rejects.toThrow(new GatewayTimeoutException(MENSAGEM_TIMEOUT));
    expect((service as any).detalheCache.size).toBe(0);
    expect((service as any).detalhePending.size).toBe(0);

    // 503 a frio.
    productService.findOne.mockRejectedValueOnce(
      new ServiceUnavailableException(MENSAGEM_INDISPONIVEL),
    );
    await expect(service.findOne({ codprod: 7, codemp: 1 })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect((service as any).detalheCache.size).toBe(0);

    // 404 a frio.
    productService.findOne.mockRejectedValueOnce(
      new NotFoundException('Produto não encontrado'),
    );
    await expect(service.findOne({ codprod: 7, codemp: 1 })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect((service as any).detalheCache.size).toBe(0);
    expect((service as any).detalhePending.size).toBe(0);

    // Chamada seguinte recupera normalmente.
    const recuperado = await service.findOne({ codprod: 7, codemp: 1 });
    expect(recuperado.codprod).toBe(7);
    expect(productService.findOne).toHaveBeenCalledTimes(4);
  });

  it('com cache vencido dentro de 1h, timeout (504) e indisponibilidade (503) devolvem valor stale sem renovar prazo', async () => {
    jest.useFakeTimers();
    const { productService, service } = montar();

    const inicial = await service.findOne({ codprod: 15, codemp: 1 });
    jest.advanceTimersByTime(QUINZE_MINUTOS + 1);

    productService.findOne.mockRejectedValueOnce(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );
    const staleTimeout = await service.findOne({ codprod: 15, codemp: 1 });
    expect(staleTimeout).toEqual(inicial);
    expect(coletarChavesProibidas(staleTimeout, CHAVES_PROIBIDAS)).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('cache vencido');

    // Não renovou prazo: próxima chamada tenta o ERP de novo e também aceita stale em 503.
    productService.findOne.mockRejectedValueOnce(
      new ServiceUnavailableException(MENSAGEM_INDISPONIVEL),
    );
    const stale503 = await service.findOne({ codprod: 15, codemp: 1 });
    expect(stale503).toEqual(inicial);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(productService.findOne).toHaveBeenCalledTimes(3);

    // Quando o ERP volta, reaquece normalmente.
    await service.findOne({ codprod: 15, codemp: 1 });
    expect(productService.findOne).toHaveBeenCalledTimes(4);
  });

  it('cache vencido há mais de 1h é descartado e o timeout sobe normalmente', async () => {
    jest.useFakeTimers();
    const { productService, service } = montar();

    await service.findOne({ codprod: 15, codemp: 1 });
    jest.advanceTimersByTime(UMA_HORA + 1);

    productService.findOne.mockRejectedValueOnce(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );

    await expect(service.findOne({ codprod: 15, codemp: 1 })).rejects.toThrow(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );
    expect((service as any).detalheCache.size).toBe(0);
  });

  it('erro 404 com cache vencido NÃO serve stale, remove entrada vencida e propaga 404', async () => {
    jest.useFakeTimers();
    const { productService, service } = montar();

    await service.findOne({ codprod: 15, codemp: 1 });
    jest.advanceTimersByTime(QUINZE_MINUTOS + 1);

    productService.findOne.mockRejectedValueOnce(
      new NotFoundException('Produto não encontrado'),
    );

    await expect(service.findOne({ codprod: 15, codemp: 1 })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(warn).not.toHaveBeenCalled();
    expect((service as any).detalheCache.size).toBe(0);
  });

  it('respeita limite máximo de 1.000 chaves no cache de findOne descartando a mais antiga (LRU) sem estender o TTL', async () => {
    jest.useFakeTimers();
    const { productService, service } = montar();

    for (let codprod = 1; codprod <= 1_000; codprod++) {
      await service.findOne({ codprod, codemp: 1 });
    }
    expect((service as any).detalheCache.size).toBe(1_000);
    expect(productService.findOne).toHaveBeenCalledTimes(1_000);

    // Aquece codprod=1 após 10 min (ainda dentro do TTL de 15 min).
    jest.advanceTimersByTime(10 * 60 * 1000);
    await service.findOne({ codprod: 1, codemp: 1 });
    expect(productService.findOne).toHaveBeenCalledTimes(1_000);

    // 1.001ª chave descarta codprod=2 (menos recente), mantendo codprod=1.
    await service.findOne({ codprod: 1_001, codemp: 1 });
    expect((service as any).detalheCache.size).toBe(1_000);
    expect(productService.findOne).toHaveBeenCalledTimes(1_001);

    await service.findOne({ codprod: 1, codemp: 1 });
    expect(productService.findOne).toHaveBeenCalledTimes(1_001);

    await service.findOne({ codprod: 2, codemp: 1 });
    expect(productService.findOne).toHaveBeenCalledTimes(1_002);

    // Após mais 5min + 1ms (> 15min do `at` original), codprod=1 expira mesmo tendo sido lido aos 10min.
    jest.advanceTimersByTime(5 * 60 * 1000 + 1);
    await service.findOne({ codprod: 1, codemp: 1 });
    expect(productService.findOne).toHaveBeenCalledTimes(1_003);
  });

  it('integração com ProductService + SankhyaRepository: catálogo público não chama findEstoquePorLocal e omite estoque/preço no SQL; autenticado preserva tudo', async () => {
    const sqlsDetalhe: string[] = [];
    const sankhya = {
      queryFirst: jest.fn(async (sql: string) => {
        if (sql.includes('from TGFPAR')) {
          return { codtab: 3 };
        }
        sqlsDetalhe.push(sql);
        return {
          codprod: 1,
          descrprod: 'FILTRO DETALHE',
          referencia: 'FD-1',
          marca: 'MARCA',
          codvol: 'UN',
          agrupmin: 1,
          impoe_agrup: 'N',
          disponivel: sql.includes('TGFEST') ? 24 : null,
          preco: sql.includes('SNK_PRECO') ? 89.9 : null,
          preco_promo: null,
          altura: 95,
          largura: 76,
          espessura: 76,
          pesobruto: 0.42,
          pesoliq: 0.38,
          compldesc: 'APLICACAO',
          ncm: '84212300',
          caracteristicas: 'ELEMENTO',
          codgrupoprod: 10,
          descrgrupoprod: 'FILTROS',
        };
      }),
      query: jest.fn(async (sql: string) => {
        if (sql.includes('from TGFVOA')) {
          return [
            {
              codprod: 1,
              codvol: 'UN',
              descrvol: 'UNIDADE',
              fator: 1,
              multipvlr: 1,
            },
          ];
        }
        if (sql.includes('from TGFEST')) {
          return [
            {
              codemp: 1,
              nomeempresa: 'MATRIZ DEMO',
              codlocal: 100,
              descrlocal: 'EXPEDICAO',
              estoque: 30,
              reservado: 6,
              disponivel: 24,
              dh_alteracao: '10/01/2026 10:00:00',
            },
          ];
        }
        return [];
      }),
    };
    const imagens = {
      capas: jest.fn(async () => new Map()),
      galeria: jest.fn(async () => ['https://cdn.local/1.png']),
    };

    const repo = new SankhyaRepository(sankhya as unknown as SankhyaService);
    const spyEstoquePorLocal = jest.spyOn(repo, 'findEstoquePorLocal');
    const productSvc = new ProductService(
      repo,
      imagens as unknown as ProductImageService,
    );
    const publicSvc = new PublicCatalogService(productSvc);

    // Público: NÃO chama findEstoquePorLocal e omite TGFEST/TGFLOC/TSIEMP/SNK_PRECO do SQL.
    const resPublico = await publicSvc.findOne({ codprod: 1, codemp: 1 });
    expect(spyEstoquePorLocal).not.toHaveBeenCalled();
    expect(sqlsDetalhe).toHaveLength(1);
    expect(sqlsDetalhe[0]).not.toMatch(/\bTGFEST\b/i);
    expect(sqlsDetalhe[0]).not.toMatch(/\bTGFLOC\b/i);
    expect(sqlsDetalhe[0]).not.toMatch(/\bTSIEMP\b/i);
    expect(sqlsDetalhe[0]).not.toMatch(/\bSNK_PRECO\b/i);
    expect(sqlsDetalhe[0]).not.toMatch(/\bFC_GET_VLR_PROMO\b/i);
    expect(coletarChavesProibidas(resPublico, CHAVES_PROIBIDAS)).toEqual([]);
    expect(resPublico).toMatchObject({
      codprod: 1,
      descrprod: 'FILTRO DETALHE',
      imagem: 'https://cdn.local/1.png',
      ncm: '84212300',
    });

    // Regressão autenticada: CONTINUA chamando findEstoquePorLocal e devolvendo saldo + estoque_por_local.
    sqlsDetalhe.length = 0;
    const resAutenticado = await productSvc.findOne({
      codprod: 1,
      codemp: 1,
      codparc: 5001,
    });
    expect(spyEstoquePorLocal).toHaveBeenCalledTimes(1);
    expect(spyEstoquePorLocal).toHaveBeenCalledWith(1, 1);
    expect(sqlsDetalhe).toHaveLength(1);
    expect(sqlsDetalhe[0]).toMatch(/\bTGFEST\b/i);
    expect(sqlsDetalhe[0]).toMatch(/\bTGFLOC\b/i);
    expect(sqlsDetalhe[0]).toMatch(/\bSNK_PRECO\b/i);
    expect(resAutenticado.disponivel).toBe(24);
    expect(resAutenticado.preco).toBe(89.9);
    expect(resAutenticado.unidades[0].disponivel).toBe(24);
    expect(resAutenticado.estoque_por_local).toEqual([
      {
        codemp: 1,
        empresa: 'MATRIZ DEMO',
        codlocal: 100,
        local: 'EXPEDICAO',
        estoque: 30,
        reservado: 6,
        disponivel: 24,
        atualizado_em: '10/01/2026 10:00:00',
      },
    ]);
  });
});

describe('B2B-40 — GET /public/products/:codprod (HTTP/Supertest): cache, 504 amigável e 404', () => {
  const MENSAGEM_TIMEOUT =
    'O ERP demorou demais para responder. Tente novamente em instantes.';
  let app: INestApplication;
  const productService = {
    search: jest.fn(),
    findOne: jest.fn(),
    findSimilares: jest.fn(),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    const modulo = await Test.createTestingModule({
      controllers: [PublicCatalogController],
      providers: [
        PublicCatalogService,
        { provide: ProductService, useValue: productService },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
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
    const svc = app.get(PublicCatalogService) as any;
    svc.cache.clear();
    svc.detalheCache.clear();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('sem cache e ERP lento: retorna 504 amigável, não cacheia erro e popula cache na recuperação', async () => {
    productService.findOne
      .mockRejectedValueOnce(new GatewayTimeoutException(MENSAGEM_TIMEOUT))
      .mockResolvedValueOnce(criarProdutoDetalheFicticio());

    const res504 = await request(app.getHttpServer())
      .get('/public/products/1')
      .set('X-API-KEY', API_KEY);

    expect(res504.status).toBe(504);
    expect(res504.body).toEqual({
      status: 'exception',
      trace_id: expect.any(String),
      show: false,
      error: MENSAGEM_TIMEOUT,
    });

    const res200 = await request(app.getHttpServer())
      .get('/public/products/1')
      .set('X-API-KEY', API_KEY);

    expect(res200.status).toBe(200);
    expect(res200.body.data.codprod).toBe(1);
    expect(coletarChavesProibidas(res200.body.data, CHAVES_SALDO)).toEqual([]);
    expect(res200.body.data).not.toHaveProperty('preco');
    expect(res200.body.data).not.toHaveProperty('codtab');
    expect(productService.findOne).toHaveBeenCalledTimes(2);
    expect(productService.findOne).toHaveBeenLastCalledWith({
      codprod: 1,
      codemp: 1,
      semPreco: true,
      semSaldo: true,
    });

    // 3ª chamada idêntica vem do cache (não bate no ERP).
    const resCache = await request(app.getHttpServer())
      .get('/public/products/1')
      .set('X-API-KEY', API_KEY);

    expect(resCache.status).toBe(200);
    expect(resCache.body.data).toEqual(res200.body.data);
    expect(productService.findOne).toHaveBeenCalledTimes(2);
  });

  it('produto inexistente retorna 404 e não entra em cache', async () => {
    productService.findOne
      .mockRejectedValueOnce(new NotFoundException('Produto não encontrado'))
      .mockResolvedValueOnce({ ...criarProdutoDetalheFicticio(), codprod: 999 });

    const res404 = await request(app.getHttpServer())
      .get('/public/products/999')
      .set('X-API-KEY', API_KEY);

    expect(res404.status).toBe(404);
    expect(productService.findOne).toHaveBeenCalledTimes(1);

    const res200 = await request(app.getHttpServer())
      .get('/public/products/999')
      .set('X-API-KEY', API_KEY);

    expect(res200.status).toBe(200);
    expect(res200.body.data.codprod).toBe(999);
    expect(productService.findOne).toHaveBeenCalledTimes(2);
  });
});
