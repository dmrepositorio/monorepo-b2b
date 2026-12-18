import 'reflect-metadata';
import {
  BadRequestException,
  GatewayTimeoutException,
  INestApplication,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ProductController } from './product.controller';
import { ProductService } from './product.service';
import { ProductImageService } from '../product-image/product-image.service';
import {
  ProdutoBusca,
  SankhyaRepository,
  UnidadeVendaRow,
} from '../sankhya/sankhya.repository';
import { SankhyaService } from '../sankhya/sankhya.service';
import { AcessoService } from '../../common/auth/acesso.service';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PrismaService } from '../../prisma/prisma.service';
import { PERMISSOES } from '../admin/permissions.catalog';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { fakeClientesErp } from '../order/testing/fake-pedido-erp';

/**
 * Testes unitários e de integração HTTP de `GET /api/products/:codprod/similares`
 * (B2B-37 / B2B-38):
 *
 *  - contagem de idas ao ERP (frio vs aquecido, com e sem similares);
 *  - preservação de preço por cliente (`codtab` isolado por `codparc`, `SNK_PRECO`
 *    e `FC_GET_VLR_PROMO_SOCIAL` sempre ao vivo) e estoque em tempo real (`TGFEST`);
 *  - isolamento de `esconderCentavo` entre perfil `empresa` e `vendedor`;
 *  - coalescência de chamadas concorrentes (`codtab` e `unidadesVenda`), TTL e limite;
 *  - SQL gerado em `SankhyaRepository.findSimilares` (`DISPONIVEL` na query externa,
 *    lookup direto por `CODPROD IN (...)` no cache aquecido, particionamento > 1000);
 *  - resposta HTTP 504 amigável (`GatewayTimeoutException`) quando o ERP estoura
 *    timeout, sem cachear erro e sem vazar detalhes internos.
 */

const API_KEY = 'chave-de-teste-b2b-37-38';
const MENSAGEM_TIMEOUT =
  'O ERP demorou demais para responder. Tente novamente em instantes.';
const CINCO_MIN = 5 * 60 * 1000;
const TRINTA_MIN = 30 * 60 * 1000;

function produtoRow(overrides: Partial<ProdutoBusca> = {}): ProdutoBusca {
  return {
    codprod: 201,
    descrprod: 'FILTRO DE OLEO SIMILAR',
    referencia: 'REF-201',
    marca: 'BOSCH',
    codvol: 'UN',
    agrupmin: 1,
    impoe_agrup: 'N',
    disponivel: 15,
    preco: 50,
    preco_promo: null,
    ...overrides,
  };
}

function unidadeRow(overrides: Partial<UnidadeVendaRow> = {}): UnidadeVendaRow {
  return {
    codprod: 201,
    codvol: 'UN',
    descrvol: 'UNIDADE',
    fator: 1,
    multipvlr: 1,
    ...overrides,
  };
}

function criarService() {
  const repo = {
    findCodtabDoCliente: jest.fn(async (codparc?: number): Promise<number> =>
      codparc ? 3 : 0,
    ),
    findSimilares: jest.fn(async () => [
      produtoRow({ codprod: 201, preco: 50, disponivel: 15 }),
      produtoRow({ codprod: 202, descrprod: 'FILTRO B', preco: 80, disponivel: 20 }),
    ]),
    findUnidadesVenda: jest.fn(async ({ codprods }: { codprods: number[] }) =>
      codprods.flatMap((c) => [
        unidadeRow({ codprod: c, codvol: 'UN', descrvol: 'UNIDADE', fator: 1, multipvlr: 1 }),
        unidadeRow({ codprod: c, codvol: 'CX', descrvol: 'CAIXA', fator: 10, multipvlr: 1 }),
      ]),
    ),
    findProdutoDetalhe: jest.fn(async () => ({
      ...produtoRow({ codprod: 100 }),
      altura: null,
      largura: null,
      espessura: null,
      pesobruto: null,
      pesoliq: null,
      compldesc: null,
      ncm: null,
      caracteristicas: null,
      codgrupoprod: null,
      descrgrupoprod: null,
    })),
    findEstoquePorLocal: jest.fn(async () => []),
  };

  const imagens = {
    capas: jest.fn(async (codprods: number[]) =>
      new Map(codprods.map((c) => [c, `https://img.local/${c}_1.png`])),
    ),
    galeria: jest.fn(async () => []),
  };

  const service = new ProductService(
    repo as unknown as SankhyaRepository,
    imagens as unknown as ProductImageService,
  );

  return { service, repo, imagens };
}

describe('B2B-37 / B2B-38 — ProductService.findSimilares (otimização e cache seguro)', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('1ª chamada faz 3 idas ao ERP (codtab + similares + unidades); 2ª chamada faz apenas 1 ida (preço/promo/estoque ao vivo)', async () => {
    const { service, repo } = criarService();

    const primeira = await service.findSimilares({
      codprod: 100,
      codemp: 1,
      codparc: 5001,
    });

    expect(repo.findCodtabDoCliente).toHaveBeenCalledTimes(1);
    expect(repo.findSimilares).toHaveBeenCalledTimes(1);
    expect(repo.findSimilares).toHaveBeenLastCalledWith({
      codprod: 100,
      codemp: 1,
      codtab: 3,
      codparc: 5001,
    });
    expect(repo.findUnidadesVenda).toHaveBeenCalledTimes(1);
    expect(primeira.produtos[0]).toMatchObject({
      codprod: 201,
      preco: 50,
      preco_original: null,
      disponivel: 15,
    });

    // ERP atualiza preço, promoção e estoque em tempo real antes da 2ª chamada.
    repo.findSimilares.mockResolvedValueOnce([
      produtoRow({ codprod: 201, preco: 60, preco_promo: 55, disponivel: 32 }),
      produtoRow({ codprod: 202, descrprod: 'FILTRO B', preco: 90, disponivel: 0 }),
    ]);

    const segunda = await service.findSimilares({
      codprod: 100,
      codemp: 1,
      codparc: 5001,
    });

    // codtab e unidades vieram do cache; findSimilares foi ao ERP passando `codprods`.
    expect(repo.findCodtabDoCliente).toHaveBeenCalledTimes(1);
    expect(repo.findUnidadesVenda).toHaveBeenCalledTimes(1);
    expect(repo.findSimilares).toHaveBeenCalledTimes(2);
    expect(repo.findSimilares).toHaveBeenLastCalledWith({
      codprod: 100,
      codemp: 1,
      codtab: 3,
      codparc: 5001,
      codprods: [201, 202],
    });

    // Preço, promoção e saldo (inclusive convertidos por unidade) refletem o valor AO VIVO.
    expect(segunda.produtos[0]).toMatchObject({
      codprod: 201,
      preco: 55,
      preco_original: 60,
      disponivel: 32,
    });
    expect(segunda.produtos[0].unidades).toEqual([
      expect.objectContaining({
        codvol: 'UN',
        fator: 1,
        preco: 55,
        preco_original: 60,
        disponivel: 32,
      }),
      expect.objectContaining({
        codvol: 'CX',
        fator: 10,
        preco: 550,
        preco_original: 600,
        disponivel: 3,
      }),
    ]);
    expect(segunda.produtos[1]).toMatchObject({
      codprod: 202,
      preco: 90,
      disponivel: 0,
    });
  });

  it('produto sem similares na TGFPAL faz 0 idas ao ERP na 2ª chamada (curto-circuito)', async () => {
    const { service, repo, imagens } = criarService();
    repo.findSimilares.mockResolvedValueOnce([]);

    const primeira = await service.findSimilares({
      codprod: 999,
      codemp: 1,
      codparc: 5001,
    });
    expect(primeira).toEqual({ produtos: [] });
    expect(repo.findCodtabDoCliente).toHaveBeenCalledTimes(1);
    expect(repo.findSimilares).toHaveBeenCalledTimes(1);
    expect(repo.findUnidadesVenda).not.toHaveBeenCalled();
    expect(imagens.capas).not.toHaveBeenCalled();

    // 2ª chamada (mesmo com outro cliente): 0 idas ao ERP.
    const segunda = await service.findSimilares({
      codprod: 999,
      codemp: 4,
      codparc: 8888,
    });
    expect(segunda).toEqual({ produtos: [] });
    expect(repo.findCodtabDoCliente).toHaveBeenCalledTimes(1);
    expect(repo.findSimilares).toHaveBeenCalledTimes(1);
    expect(repo.findUnidadesVenda).not.toHaveBeenCalled();
    expect(imagens.capas).not.toHaveBeenCalled();
  });

  it('não mistura codtab entre clientes diferentes nem chama codtab em semPreco=true', async () => {
    const { service, repo } = criarService();
    repo.findCodtabDoCliente.mockImplementation(async (codparc?: number) => {
      if (codparc === 5001) return 3;
      if (codparc === 5002) return 7;
      return 0;
    });

    await service.findSimilares({ codprod: 100, codemp: 1, codparc: 5001 });
    await service.findSimilares({ codprod: 100, codemp: 1, codparc: 5002 });
    await service.findSimilares({ codprod: 100, codemp: 1, semPreco: true });
    await service.findSimilares({ codprod: 100, codemp: 1 });

    expect(repo.findCodtabDoCliente).toHaveBeenCalledTimes(2);
    expect(repo.findCodtabDoCliente).toHaveBeenNthCalledWith(1, 5001);
    expect(repo.findCodtabDoCliente).toHaveBeenNthCalledWith(2, 5002);

    expect(repo.findSimilares).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ codtab: 3, codparc: 5001 }),
    );
    expect(repo.findSimilares).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ codtab: 7, codparc: 5002, codprods: [201, 202] }),
    );
    expect(repo.findSimilares).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ codtab: null, codparc: undefined, codprods: [201, 202] }),
    );
    expect(repo.findSimilares).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({ codtab: 0, codparc: undefined, codprods: [201, 202] }),
    );
  });

  it('cache de similares guarda códigos brutos antes de esconderCentavo (empresa não esconde itens do vendedor)', async () => {
    const { service, repo } = criarService();
    repo.findSimilares.mockResolvedValue([
      produtoRow({ codprod: 301, preco: 0.01, disponivel: 5 }),
    ]);

    const visaoEmpresa = await service.findSimilares({
      codprod: 150,
      codemp: 1,
      codparc: 5001,
      esconderCentavo: true,
    });
    expect(visaoEmpresa.produtos).toEqual([]);

    const visaoVendedor = await service.findSimilares({
      codprod: 150,
      codemp: 1,
      codparc: 5001,
      esconderCentavo: false,
    });
    expect(visaoVendedor.produtos).toHaveLength(1);
    expect(visaoVendedor.produtos[0].codprod).toBe(301);
    expect(repo.findSimilares).toHaveBeenLastCalledWith(
      expect.objectContaining({ codprods: [301] }),
    );
  });

  it('coalesce chamadas concorrentes de codtab (ex.: PDP findOne + findSimilares) e de unidadesVenda', async () => {
    const { service, repo } = criarService();
    let soltarCodtab!: (v: number) => void;
    let soltarUnidades!: (v: UnidadeVendaRow[]) => void;

    repo.findCodtabDoCliente.mockReturnValueOnce(
      new Promise((r) => (soltarCodtab = r)),
    );
    repo.findUnidadesVenda.mockReturnValueOnce(
      new Promise((r) => (soltarUnidades = r)),
    );

    const pDetalhe = service.findOne({ codprod: 100, codemp: 1, codparc: 5001 });
    const pSimilares1 = service.findSimilares({ codprod: 100, codemp: 1, codparc: 5001 });
    const pSimilares2 = service.findSimilares({ codprod: 100, codemp: 1, codparc: 5001 });

    expect(repo.findCodtabDoCliente).toHaveBeenCalledTimes(1);
    soltarCodtab(3);

    // Aguarda findSimilares/findProdutoDetalhe resolverem e chegarem em findUnidadesVenda.
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    soltarUnidades([
      unidadeRow({ codprod: 100 }),
      unidadeRow({ codprod: 201 }),
      unidadeRow({ codprod: 202 }),
    ]);

    const [detalhe, s1, s2] = await Promise.all([pDetalhe, pSimilares1, pSimilares2]);
    expect(detalhe.codtab).toBe(3);
    expect(s1.produtos).toHaveLength(2);
    expect(s2.produtos).toHaveLength(2);
    expect(repo.findCodtabDoCliente).toHaveBeenCalledTimes(1);
    // pSimilares1 e pSimilares2 compartilham a busca em curso de [201, 202].
    expect(repo.findUnidadesVenda.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('expira cache de codtab após 5 min e de similares/unidades após 30 min', async () => {
    jest.useFakeTimers();
    const { service, repo } = criarService();

    await service.findSimilares({ codprod: 100, codemp: 1, codparc: 5001 });
    expect(repo.findCodtabDoCliente).toHaveBeenCalledTimes(1);
    expect(repo.findSimilares).toHaveBeenCalledTimes(1);
    expect(repo.findUnidadesVenda).toHaveBeenCalledTimes(1);

    // Após 5 min: só codtab vence; similares e unidades continuam no cache.
    jest.advanceTimersByTime(CINCO_MIN + 1);
    await service.findSimilares({ codprod: 100, codemp: 1, codparc: 5001 });
    expect(repo.findCodtabDoCliente).toHaveBeenCalledTimes(2);
    expect(repo.findSimilares).toHaveBeenLastCalledWith(
      expect.objectContaining({ codprods: [201, 202] }),
    );
    expect(repo.findUnidadesVenda).toHaveBeenCalledTimes(1);

    // Após +25 min (total > 30 min): similares e unidades vencem e consultam ERP de novo.
    jest.advanceTimersByTime(TRINTA_MIN);
    await service.findSimilares({ codprod: 100, codemp: 1, codparc: 5001 });
    expect(repo.findCodtabDoCliente).toHaveBeenCalledTimes(3);
    expect(repo.findSimilares).toHaveBeenLastCalledWith({
      codprod: 100,
      codemp: 1,
      codtab: 3,
      codparc: 5001,
    });
    expect(repo.findUnidadesVenda).toHaveBeenCalledTimes(2);
  });

  it('erro/timeout do ERP em qualquer etapa não entra em cache e a chamada seguinte recupera', async () => {
    const { service, repo } = criarService();

    repo.findCodtabDoCliente.mockRejectedValueOnce(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );
    await expect(
      service.findSimilares({ codprod: 100, codemp: 1, codparc: 5001 }),
    ).rejects.toBeInstanceOf(GatewayTimeoutException);

    repo.findSimilares.mockRejectedValueOnce(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );
    await expect(
      service.findSimilares({ codprod: 100, codemp: 1, codparc: 5001 }),
    ).rejects.toBeInstanceOf(GatewayTimeoutException);

    repo.findUnidadesVenda.mockRejectedValueOnce(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );
    await expect(
      service.findSimilares({ codprod: 100, codemp: 1, codparc: 5001 }),
    ).rejects.toBeInstanceOf(GatewayTimeoutException);

    // Na tentativa seguinte o ERP responde e o resultado sai completo.
    const ok = await service.findSimilares({ codprod: 100, codemp: 1, codparc: 5001 });
    expect(ok.produtos).toHaveLength(2);
    expect(ok.produtos[0].unidades).toHaveLength(2);
  });

  it('respeita limite máximo de chaves nos caches em memória (descarta a mais antiga)', async () => {
    const { service, repo } = criarService();
    (service as any).MAX_CODTAB_CHAVES = 2;
    (service as any).MAX_SIMILARES_CHAVES = 2;
    repo.findSimilares.mockResolvedValue([]);

    await service.findSimilares({ codprod: 1, codemp: 1, codparc: 10 });
    await service.findSimilares({ codprod: 2, codemp: 1, codparc: 20 });
    await service.findSimilares({ codprod: 3, codemp: 1, codparc: 30 });

    expect((service as any).codtabCache.size).toBe(2);
    expect((service as any).similaresCodigosCache.size).toBe(2);
    expect((service as any).codtabCache.has(10)).toBe(false);
    expect((service as any).similaresCodigosCache.has(1)).toBe(false);
  });
});

describe('B2B-37 / B2B-38 — SankhyaRepository.findSimilares (SQL gerado)', () => {
  function criarRepo() {
    const sankhya = {
      query: jest.fn(async () => []),
      queryFirst: jest.fn(async () => null),
    };
    const repo = new SankhyaRepository(sankhya as unknown as SankhyaService);
    return { repo, sankhya };
  }

  it('sem codprods usa subconsulta TGFPAL e avalia DISPONIVEL (TGFEST) na query externa após FETCH FIRST', async () => {
    const { repo, sankhya } = criarRepo();

    await repo.findSimilares({ codprod: 70883, codemp: 1, codtab: 3, codparc: 5001 });

    expect(sankhya.query).toHaveBeenCalledTimes(1);
    const sql = (sankhya.query.mock.calls[0] as unknown[])[0] as string;

    expect(sql).toContain('select a.CODPRODALT from TGFPAL a');
    expect(sql).toContain('where a.CODPROD = 70883');
    expect(sql).toContain('SNK_PRECO(3, b.CODPROD) as preco');
    expect(sql).toContain('FC_GET_VLR_PROMO_SOCIAL(1, b.CODPROD, 5001, sysdate, 1) as preco_promo');
    expect(sql).toContain('fetch first 100 rows only');

    // DISPONIVEL (TGFEST) deve estar na query externa referenciando b.CODPROD, não na interna (p.CODPROD).
    const [externa, interna] = sql.split('from (select p.CODPROD');
    expect(externa).toContain('from TGFEST e');
    expect(externa).toContain('where e.CODPROD = b.CODPROD');
    expect(interna).not.toContain('from TGFEST e');
    expect(interna).not.toContain('e.CODPROD = p.CODPROD');
  });

  it('com codprods usa lookup direto por PK (sem TGFPAL), mantendo ATIVO/USOPROD, preço e estoque ao vivo', async () => {
    const { repo, sankhya } = criarRepo();

    await repo.findSimilares({
      codprod: 70883,
      codemp: 1,
      codtab: 3,
      codparc: 5001,
      codprods: [201, 202, 201],
    });

    expect(sankhya.query).toHaveBeenCalledTimes(1);
    const sql = (sankhya.query.mock.calls[0] as unknown[])[0] as string;

    expect(sql).not.toContain('TGFPAL');
    expect(sql).toContain('p.CODPROD in (201, 202)');
    expect(sql).toContain("p.ATIVO = 'S' and p.USOPROD = 'R'");
    expect(sql).toContain('SNK_PRECO(3, b.CODPROD) as preco');
    expect(sql).toContain('from TGFEST e');
  });

  it('com codprods=[] retorna vazio sem consultar o ERP', async () => {
    const { repo, sankhya } = criarRepo();

    expect(
      await repo.findSimilares({
        codprod: 70883,
        codemp: 1,
        codtab: 3,
        codprods: [],
      }),
    ).toEqual([]);
    expect(sankhya.query).not.toHaveBeenCalled();
  });

  it('particiona codprods > 1000 em blocos IN (...) de até 1000 itens (evita ORA-01795)', async () => {
    const { repo, sankhya } = criarRepo();
    const codprods = Array.from({ length: 1250 }, (_, i) => i + 1);

    await repo.findSimilares({
      codprod: 70883,
      codemp: 1,
      codtab: 0,
      codprods,
    });

    const sql = (sankhya.query.mock.calls[0] as unknown[])[0] as string;
    const blocos = sql.match(/p\.CODPROD in \([^)]+\)/g) ?? [];
    expect(blocos).toHaveLength(2);
    expect(blocos[0]?.split(',').length).toBe(1000);
    expect(blocos[1]?.split(',').length).toBe(250);
  });
});

describe('B2B-37 / B2B-38 — GET /api/products/:codprod/similares ponta a ponta (timeout -> 504 amigável)', () => {
  let app: INestApplication;
  let httpRequest: jest.Mock;
  let sankhyaService: SankhyaService;
  const origApiKey = process.env.API_KEY;
  const origUrl = process.env.API_SANKHYA_URL;
  const origUser = process.env.SANKHYA_USERNAME;
  const origPass = process.env.SANKHYA_PASSWORD;

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      if (token !== 'tok-empresa-1') return null;
      return { sid: 'sid-1', userId: 10, codvend: 201, codemp: 1 };
    }),
  };

  const prisma = {
    users: {
      findUnique: jest.fn(async () => ({
        id: BigInt(10),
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
      })),
    },
  };

  const imagens = {
    capas: jest.fn(async () => new Map<number, string>()),
    galeria: jest.fn(async () => []),
  };

  function respostaDbExplorer(fields: string[], rows: unknown[][]) {
    return {
      data: {
        status: '1',
        responseBody: {
          fieldsMetadata: fields.map((name) => ({ name })),
          rows,
        },
      },
    };
  }

  function erroTimeoutAxios() {
    return Object.assign(new Error('timeout of 60000ms exceeded'), {
      code: 'ECONNABORTED',
    });
  }

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    process.env.API_SANKHYA_URL = 'http://erp.local/mge/service.sbr';
    process.env.SANKHYA_USERNAME = 'tecnico';
    process.env.SANKHYA_PASSWORD = 'segredo-de-teste';

    const modulo = await Test.createTestingModule({
      controllers: [ProductController],
      providers: [
        ProductService,
        SankhyaRepository,
        SankhyaService,
        AcessoService,
        { provide: ClientesErpService, useValue: fakeClientesErp({}) },
        { provide: ProductImageService, useValue: imagens },
        { provide: TokenService, useValue: tokens },
        { provide: PrismaService, useValue: prisma },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    sankhyaService = modulo.get(SankhyaService);
    httpRequest = jest.fn();
    (sankhyaService as any).http = { request: httpRequest };
    // Pré-aquece a sessão técnica para contar apenas chamadas DbExplorerSP.executeQuery.
    (sankhyaService as any).session = 'sess-tecnica-ok';

    app = modulo.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
        exceptionFactory: () => new BadRequestException('Parâmetro inválido'),
      }),
    );
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    httpRequest.mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    if (origApiKey === undefined) delete process.env.API_KEY;
    else process.env.API_KEY = origApiKey;
    if (origUrl === undefined) delete process.env.API_SANKHYA_URL;
    else process.env.API_SANKHYA_URL = origUrl;
    if (origUser === undefined) delete process.env.SANKHYA_USERNAME;
    else process.env.SANKHYA_USERNAME = origUser;
    if (origPass === undefined) delete process.env.SANKHYA_PASSWORD;
    else process.env.SANKHYA_PASSWORD = origPass;
    await app.close();
  });

  it('devolve 504 amigável quando o ERP estoura timeout (ECONNABORTED) e recupera na chamada seguinte', async () => {
    // 1) codtab responde (3), mas findSimilares estoura timeout de 60s.
    httpRequest
      .mockResolvedValueOnce(respostaDbExplorer(['CODTAB'], [[3]]))
      .mockRejectedValueOnce(erroTimeoutAxios());

    const falha = await request(app.getHttpServer())
      .get('/api/products/70883/similares')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', 'Bearer tok-empresa-1');

    expect(falha.status).toBe(504);
    expect(falha.body).toEqual({
      status: 'exception',
      trace_id: expect.any(String),
      show: false,
      error: MENSAGEM_TIMEOUT,
    });
    expect(JSON.stringify(falha.body)).not.toMatch(/Sankhya|Oracle|ORA-|DbExplorerSP/i);

    // 2) ERP volta ao normal: codtab já está em cache (0 idas), findSimilares + unidades rodam (2 idas).
    httpRequest
      .mockResolvedValueOnce(
        respostaDbExplorer(
          [
            'CODPROD',
            'DESCRPROD',
            'REFERENCIA',
            'MARCA',
            'CODVOL',
            'AGRUPMIN',
            'IMPOE_AGRUP',
            'DISPONIVEL',
            'PRECO',
            'PRECO_PROMO',
          ],
          [[201, 'BOBINA IGNICAO', 'REF-201', 'BOSCH', 'UN', 1, 'N', 12, 125.5, null]],
        ),
      )
      .mockResolvedValueOnce(
        respostaDbExplorer(
          ['CODPROD', 'CODVOL', 'DESCRVOL', 'FATOR', 'MULTIPVLR'],
          [[201, 'UN', 'UNIDADE', 1, 1]],
        ),
      );

    const recuperado = await request(app.getHttpServer())
      .get('/api/products/70883/similares')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', 'Bearer tok-empresa-1');

    expect(recuperado.status).toBe(200);
    expect(recuperado.body.data.produtos).toHaveLength(1);
    expect(recuperado.body.data.produtos[0]).toMatchObject({
      codprod: 201,
      preco: 125.5,
      disponivel: 12,
    });
    // 2 da chamada que deu timeout + 2 da chamada recuperada = 4 (codtab veio do cache).
    expect(httpRequest).toHaveBeenCalledTimes(4);

    // 3) 3ª chamada (tudo aquecido): apenas 1 ida ao ERP (preço + estoque ao vivo).
    httpRequest.mockResolvedValueOnce(
      respostaDbExplorer(
        [
          'CODPROD',
          'DESCRPROD',
          'REFERENCIA',
          'MARCA',
          'CODVOL',
          'AGRUPMIN',
          'IMPOE_AGRUP',
          'DISPONIVEL',
          'PRECO',
          'PRECO_PROMO',
        ],
        [[201, 'BOBINA IGNICAO', 'REF-201', 'BOSCH', 'UN', 1, 'N', 9, 130, null]],
      ),
    );

    const aquecido = await request(app.getHttpServer())
      .get('/api/products/70883/similares')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', 'Bearer tok-empresa-1');

    expect(aquecido.status).toBe(200);
    expect(aquecido.body.data.produtos[0]).toMatchObject({
      codprod: 201,
      preco: 130,
      disponivel: 9,
    });
    expect(httpRequest).toHaveBeenCalledTimes(5);
  });
});
