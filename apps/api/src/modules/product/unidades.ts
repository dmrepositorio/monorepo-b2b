import type { UnidadeVendaRow } from '../catalogo-erp/catalogo-erp.service';

/**
 * Unidade em que o cliente pode comprar o produto.
 *
 * O ERP grava quantidade e preço sempre na unidade padrão e confere o
 * agrupamento mínimo (TGFPRO.AGRUPMIN) também nela — 1 CX de 10 PC passa com
 * AGRUPMIN 10; 1 PC não. Daqui sai o `passo` de cada unidade, que é o salto do
 * campo de quantidade: AGRUPMIN ÷ fator.
 */
export type UnidadeVenda = {
  codvol: string;
  descricao: string | null;
  /** Quantas unidades padrão há em 1 desta. 1 na padrão. */
  fator: number;
  /** Ajuste do preço da embalagem (TGFVOA.MULTIPVLR): preço = padrão × fator × multiplicador. */
  multiplicador: number;
  /** Quantidade mínima e múltiplo nesta unidade. */
  passo: number;
  padrao: boolean;
};

/**
 * Monta as unidades de cada produto. A padrão vem sempre; uma alternativa
 * cujo fator não fecha com o agrupamento mínimo (ex.: AGRUPMIN 4, CX de 6)
 * fica de fora, porque nenhuma quantidade inteira dela passaria no ERP.
 */
export function unidadesPorProduto(
  linhas: UnidadeVendaRow[],
  agrupamento: (codprod: number) => number | null,
): Map<number, UnidadeVenda[]> {
  const mapa = new Map<number, UnidadeVenda[]>();

  for (const l of linhas) {
    const codprod = Number(l.codprod);
    const codvol = l.codvol?.trim();
    if (!codvol) continue;

    const fator = Number(l.fator);
    const passo = passoDaUnidade(agrupamento(codprod), fator);
    if (passo === null) continue;

    const lista = mapa.get(codprod) ?? [];
    lista.push({
      codvol,
      descricao: l.descrvol?.trim() || null,
      fator,
      multiplicador: Number(l.multipvlr) || 1,
      passo,
      padrao: fator === 1,
    });
    mapa.set(codprod, lista);
  }

  for (const lista of mapa.values()) lista.sort((a, b) => a.fator - b.fator);

  return mapa;
}

function passoDaUnidade(agrupamento: number | null, fator: number) {
  if (!agrupamento || agrupamento <= 1) return 1;
  if (fator % agrupamento === 0) return 1;
  if (agrupamento % fator === 0) return agrupamento / fator;
  return null;
}

/** Preço e saldo convertidos para a unidade. */
export function naUnidade(
  u: UnidadeVenda,
  preco: number | null,
  precoOriginal: number | null,
  disponivel: number,
) {
  const converter = (v: number | null) =>
    v === null ? null : Math.round(v * u.fator * u.multiplicador * 100) / 100;

  return {
    ...u,
    preco: converter(preco),
    preco_original: converter(precoOriginal),
    disponivel: Math.floor(disponivel / u.fator),
  };
}
