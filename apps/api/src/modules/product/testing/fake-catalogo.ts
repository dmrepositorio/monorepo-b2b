import type { BuscaProdutosService, ProdutoEspelho } from '../../catalogo-erp/busca-produtos.service';
import type { CatalogoConfigService } from '../../catalogo-erp/catalogo-config.service';
import type {
  CatalogoErpService,
  ProdutoDetalheErp,
} from '../../catalogo-erp/catalogo-erp.service';
import type { ProductImageService } from '../../product-image/product-image.service';
import { ProductService } from '../product.service';

/** Produto do espelho para os testes. */
export function produtoEspelho(over: Partial<ProdutoEspelho> = {}): ProdutoEspelho {
  return {
    codprod: 1,
    descrprod: 'FILTRO DE OLEO',
    referencia: 'FO-1',
    marca: 'MARCA',
    codvol: 'UN',
    agrupmin: 1,
    impoe_agrup: 'N',
    preco_base: 10,
    codgrupoprod: 10501012,
    codigos: 'FO1',
    ...over,
  };
}

export function produtoDetalhe(over: Partial<ProdutoDetalheErp> = {}): ProdutoDetalheErp {
  return {
    codprod: 1,
    descrprod: 'FILTRO DETALHE',
    referencia: 'FD-1',
    marca: 'MARCA',
    codvol: 'UN',
    agrupmin: 1,
    impoe_agrup: 'N',
    ativo: true,
    revenda: true,
    compldesc: 'APLICACAO',
    ncm: '84212300',
    caracteristicas: 'ELEMENTO',
    codgrupoprod: 10,
    descrgrupoprod: 'FILTROS',
    altura: 95,
    largura: 76,
    espessura: 76,
    pesobruto: 0.42,
    pesoliq: 0.38,
    ...over,
  };
}

/**
 * Dublês das leituras do catálogo (ERP pela API Gateway e espelho no
 * Postgres). Cada método é um jest.fn com um padrão simples, trocável no teste.
 */
export function fakeCatalogo(grupos?: unknown) {
  const erp = {
    codtabDoCliente: jest.fn(async (_codparc?: number) => 0),
    precosDoCliente: jest.fn(
      async (_codtab: number, ids: number[]) => new Map(ids.map((c) => [c, 10])),
    ),
    disponivel: jest.fn(
      async (ids: number[], _codemp: number, _locais: number[] | null) =>
        new Map(ids.map((c) => [c, 5])),
    ),
    estoquePorLocal: jest.fn(async () => [] as Awaited<ReturnType<CatalogoErpService['estoquePorLocal']>>),
    unidades: jest.fn(async (ids: number[]) =>
      ids.map((c) => ({ codprod: c, codvol: 'UN', descrvol: 'UNIDADE', fator: 1, multipvlr: 1 })),
    ),
    detalhe: jest.fn(async (codprod: number) => produtoDetalhe({ codprod })),
    alternativos: jest.fn(async (_codprod: number) => [] as number[]),
    codigosSimilares: jest.fn(async (_codprod: number) => [] as number[]),
    similaresDe: jest.fn(async (_ids: number[]) => [] as number[]),
    grupo: jest.fn(async (codgrupoprod: number) => ({
      codgrupoprod,
      descrgrupoprod: 'GRUPO',
      codgrupai: null as number | null,
      grau: 2 as number | null,
      analitico: 'N',
    })),
    empresasDoGrupo: jest.fn(async (codemp: number) => [codemp]),
  };
  const busca = {
    vitrine: jest.fn(async (_f: unknown, _limit: number) => [produtoEspelho()]),
    exatos: jest.fn(async (_t: string, _f: unknown, _limit: number) => [] as ProdutoEspelho[]),
    marcasEntre: jest.fn(async (_p: string[]) => new Set<string>()),
    codigosQueBatem: jest.fn(async (_t: string, _l?: number) => [] as number[]),
    porPalavras: jest.fn(
      async (_t: string, _o: unknown, _f: unknown, _limit: number) => [produtoEspelho()],
    ),
    porCodprods: jest.fn(async (ids: number[], _limit?: number) => ids.map((codprod) => produtoEspelho({ codprod }))),
  };
  const config = {
    locaisVenda: jest.fn(async () => null as number[] | null),
  };
  const imagens = {
    capas: jest.fn(async () => new Map<number, string>()),
    galeria: jest.fn(async () => [] as string[]),
  };
  const servico = new ProductService(
    erp as unknown as CatalogoErpService,
    busca as unknown as BuscaProdutosService,
    config as unknown as CatalogoConfigService,
    imagens as unknown as ProductImageService,
    grupos as never,
  );
  return { erp, busca, config, imagens, servico };
}
