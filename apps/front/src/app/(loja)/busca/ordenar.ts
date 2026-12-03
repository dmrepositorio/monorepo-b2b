import type { Produto } from '@/lib/api/types';
import type { OrdemBusca } from './query';

function texto(v: string | null | undefined) {
  return (v ?? '').trim().toLocaleLowerCase('pt-BR');
}

function saldoOrdenavel(v: number | undefined): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/**
 * A API pagina por cursor e não aceita `sort`. Ordena só o lote já carregado
 * — igual o catálogo do Bruno aplica sort na lista da página, sem inventar
 * total no servidor.
 */
export function ordenarProdutos(
  lista: Produto[],
  ordem: OrdemBusca,
  logado: boolean,
): Produto[] {
  if (ordem === 'relevancia') return lista;
  const usaPreco = logado && (ordem === 'preco_asc' || ordem === 'preco_desc');
  const usaEstoque = logado && ordem === 'estoque_desc';
  const copia = [...lista];
  copia.sort((a, b) => {
    if (usaPreco) {
      const pa = a.preco ?? Number.POSITIVE_INFINITY;
      const pb = b.preco ?? Number.POSITIVE_INFINITY;
      const d = pa - pb;
      return ordem === 'preco_desc' ? -d : d;
    }
    if (usaEstoque) {
      return saldoOrdenavel(b.disponivel) - saldoOrdenavel(a.disponivel);
    }
    const na = texto(a.descrprod);
    const nb = texto(b.descrprod);
    const d = na.localeCompare(nb, 'pt-BR');
    return ordem === 'nome_desc' ? -d : d;
  });
  return copia;
}
