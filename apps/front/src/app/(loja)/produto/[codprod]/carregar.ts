import { cache } from 'react';
import { apiServer, SSR_VITRINE_TIMEOUT_MS } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import type { ListaProdutos, Produto, ProdutoDetalhe, UsuarioSessao } from '@/lib/api/types';
import { getSession } from '@/features/auth/session';
import { soVitrine } from '@/lib/api/produto-vitrine';

export type ProdutoCarregado = {
  produto: ProdutoDetalhe;
  sessao: UsuarioSessao | null;
};

function codprodValido(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Um fetch por request (metadata + page). Deslogado vai em
 * `/public/products/:id` de propósito: essa rota não traz `preco`.
 */
export const carregarProduto = cache(
  async (codprodRaw: string): Promise<ProdutoCarregado | null> => {
    const codprod = codprodValido(codprodRaw);
    if (!codprod) return null;

    const sessao = await getSession();

    try {
      if (sessao) {
        const qs = new URLSearchParams({
          codemp: String(sessao.empresa.codemp),
        });
        if (sessao.customer?.codparc) {
          qs.set('codparc', String(sessao.customer.codparc));
        }
        const produto = await apiServer<ProdutoDetalhe>(
          `/products/${codprod}?${qs}`,
        );
        return { produto, sessao };
      }

      const produto = await apiServer<ProdutoDetalhe>(
        `/public/products/${codprod}`,
      );
      return { produto, sessao: null };
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 404) return null;
      throw e;
    }
  },
);

export async function carregarRelacionados(
  atual: number,
  sessao: UsuarioSessao | null,
): Promise<Produto[]> {
  try {
    if (sessao && Number(sessao.empresa?.codemp) > 0) {
      const qs = new URLSearchParams({
        codemp: String(sessao.empresa.codemp),
        limit: '20',
      });
      if (sessao.customer?.codparc) {
        qs.set('codparc', String(sessao.customer.codparc));
      }
      const data = await apiServer<ListaProdutos>(`/products?${qs}`, {
        timeoutMs: SSR_VITRINE_TIMEOUT_MS,
      });
      return soVitrine(
        data.produtos.filter((p) => p.codprod !== atual),
        3,
      );
    }
    const data = await apiServer<ListaProdutos>('/public/products?limit=20', {
      timeoutMs: SSR_VITRINE_TIMEOUT_MS,
    });
    return soVitrine(
      data.produtos.filter((p) => p.codprod !== atual),
      3,
    ).map((p) => {
        const { preco, codtab, ...resto } = p;
        void preco;
        void codtab;
        return resto;
      });
  } catch {
    return [];
  }
}
