import { apiClient } from '@/lib/api/client';
import type { Produto } from '@/lib/api/types';
import type { CartContextValue } from './cart-provider';

/**
 * Leva o carrinho para outro cliente sem perder os itens: consulta o preço
 * de cada um na tabela do novo cliente e começa outro rascunho. Produto que
 * não responder fica com o preço que tinha — quem fecha o valor é o ERP.
 */
export async function levarCarrinhoPara(
  cart: CartContextValue,
  codparc: number,
  codemp: number,
): Promise<void> {
  if (cart.itens.length === 0) {
    cart.clear();
    return;
  }
  const respostas = await Promise.allSettled(
    cart.itens.map((i) =>
      apiClient<Produto>(`/products/${i.codprod}?codemp=${codemp}&codparc=${codparc}`),
    ),
  );
  cart.trocarCliente(
    respostas.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
  );
}
