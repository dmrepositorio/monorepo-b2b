import type { Produto, UnidadeVenda } from './types';

/** Unidade escolhida; sem `codvol` (ou desconhecido), a padrão. */
export function unidadeDe(
  unidades: UnidadeVenda[] | null | undefined,
  codvol: string | null | undefined,
): UnidadeVenda | undefined {
  const lista = unidades ?? [];
  return lista.find((u) => u.codvol === codvol) ?? lista.find((u) => u.padrao);
}

/**
 * O produto com preço, saldo, unidade e passo da unidade escolhida — o resto
 * do código (carrinho, stepper, qty.ts) continua lendo os campos de sempre.
 */
export function produtoNaUnidade(produto: Produto, codvol: string | null | undefined): Produto {
  const u = unidadeDe(produto.unidades, codvol);
  if (!u || u.padrao) return produto;
  return {
    ...produto,
    unidade: u.codvol,
    // Catálogo público não traz saldo nem preço: continua sem.
    disponivel: produto.disponivel === undefined ? undefined : u.disponivel,
    agrupamento_minimo: u.passo > 1 ? u.passo : null,
    preco: produto.preco === undefined ? undefined : (u.preco ?? null),
    preco_original: produto.preco === undefined ? undefined : (u.preco_original ?? null),
  };
}

/** "CX c/ 10 PC" na alternativa; só o código na padrão. */
export function rotuloUnidade(u: UnidadeVenda, unidades: UnidadeVenda[]): string {
  const padrao = unidades.find((x) => x.padrao);
  if (u.padrao || !padrao) return u.codvol;
  return `${u.codvol} c/ ${u.fator.toLocaleString('pt-BR')} ${padrao.codvol}`;
}
