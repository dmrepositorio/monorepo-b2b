'use client';

import { useCallback, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useSession } from '@/features/auth/session-provider';
import { useCart } from './cart-provider';
import type { Produto } from '@/lib/api/types';

/**
 * O caminho único de "adicionar ao carrinho".
 *
 * Existe porque o card e a linha da busca faziam a mesma coisa por conta
 * própria: chamavam `add()` direto, sem olhar a sessão. Deslogado, o item ia
 * para o localStorage em silêncio e o contador do header nem aparece — da
 * cadeira do usuário, o clique não fazia nada.
 *
 * Agora, sem sessão, manda para o login levando `next`: depois de entrar a
 * pessoa volta para onde estava, em vez de cair na home e perder a busca.
 *
 * `adicionado` fica true por um instante para o botão poder confirmar. Sem
 * isso, o único retorno visível é um número mudando no canto da tela, e quem
 * clicou não percebe.
 */
export function useAdicionarAoCarrinho() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { logado } = useSession();
  const { add, setItem } = useCart();
  const [adicionado, setAdicionado] = useState(false);

  const adicionar = useCallback(
    (produto: Produto, quantidade: number) => {
      if (!logado) {
        const query = params.toString();
        const volta = query ? `${pathname}?${query}` : pathname;
        router.push(`/entrar?next=${encodeURIComponent(volta)}`);
        return;
      }

      add(produto, quantidade);
      setAdicionado(true);
      setTimeout(() => setAdicionado(false), 1400);
    },
    [logado, add, router, pathname, params],
  );

  const definir = useCallback(
    (produto: Produto, quantidade: number) => {
      if (!logado) {
        const query = params.toString();
        const volta = query ? `${pathname}?${query}` : pathname;
        router.push(`/entrar?next=${encodeURIComponent(volta)}`);
        return;
      }
      setItem(produto, quantidade);
    },
    [logado, setItem, router, pathname, params],
  );

  return { adicionar, definir, adicionado, logado };
}
