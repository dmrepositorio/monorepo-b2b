// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Produto } from '@/lib/api/types';
import { CartProvider, useCart, type CartContextValue } from './cart-provider';

vi.mock('@/features/auth/session-provider', () => ({
  useSession: () => ({ sessao: null }),
}));

const PRODUTO_BASE: Produto = {
  codprod: 101,
  descrprod: 'Filtro de óleo',
  referencia: 'FO-101',
  marca: 'Tecfil',
  unidade: 'PC',
  agrupamento_minimo: 1,
  imagem: null,
  preco: 125,
};

function CartProbe({ onReady }: { onReady: (cart: CartContextValue) => void }) {
  const cart = useCart();
  onReady(cart);
  return (
    <div data-testid="cart-state">
      {cart.hydrated ? `${cart.uuid}:${cart.revisao}:${cart.count}` : 'loading'}
    </div>
  );
}

function criarMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('CartProvider — persistência de revisão no storage do carrinho (B2B-31)', () => {
  beforeEach(() => {
    const storage = criarMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    Object.defineProperty(window, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('sincronizarRevisao avança e persiste no localStorage sem editar itens, mantendo monotonicidade após reload', async () => {
    let cartAtual!: CartContextValue;

    const { unmount } = render(
      <CartProvider>
        <CartProbe onReady={(c) => (cartAtual = c)} />
      </CartProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('cart-state').textContent).not.toBe('loading');
    });

    act(() => {
      cartAtual.add(PRODUTO_BASE, 2);
    });

    const uuidInicial = cartAtual.uuid;
    const revisaoAposAdd = cartAtual.revisao;
    expect(revisaoAposAdd).toBe(2);
    expect(cartAtual.itens).toHaveLength(1);
    expect(cartAtual.itens[0].quantidade).toBe(2);

    // Avança para revisão explícita (ex.: refazer no checkout)
    let retornada = 0;
    act(() => {
      retornada = cartAtual.sincronizarRevisao(3);
    });
    expect(retornada).toBe(3);
    expect(cartAtual.revisao).toBe(3);
    expect(cartAtual.itens).toHaveLength(1);
    expect(cartAtual.itens[0].quantidade).toBe(2);

    // Monotonicidade: valor menor ou igual não regride a revisão
    act(() => {
      retornada = cartAtual.sincronizarRevisao(2);
    });
    expect(retornada).toBe(3);
    expect(cartAtual.revisao).toBe(3);

    // Sem argumento: avança +1
    act(() => {
      retornada = cartAtual.sincronizarRevisao();
    });
    expect(retornada).toBe(4);
    expect(cartAtual.revisao).toBe(4);

    // Storage reflete exatamente uuid, revisão e itens intactos
    const salvoRaw = localStorage.getItem('b2b-carrinho');
    expect(salvoRaw).toBeTruthy();
    const salvo = JSON.parse(salvoRaw!);
    expect(salvo.uuid).toBe(uuidInicial);
    expect(salvo.revisao).toBe(4);
    expect(salvo.itens).toHaveLength(1);
    expect(salvo.itens[0].quantidade).toBe(2);

    // Simula reload da página (desmonta e remonta CartProvider)
    unmount();

    render(
      <CartProvider>
        <CartProbe onReady={(c) => (cartAtual = c)} />
      </CartProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('cart-state').textContent).toBe(`${uuidInicial}:4:1`);
    });
    expect(cartAtual.uuid).toBe(uuidInicial);
    expect(cartAtual.revisao).toBe(4);
    expect(cartAtual.itens[0].quantidade).toBe(2);
  });
});
