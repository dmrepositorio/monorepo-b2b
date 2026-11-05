'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { v4 as uuidv4 } from 'uuid';
import { minimo, normalizar } from '@/lib/api/qty';
import type { Produto, UnidadeVenda } from '@/lib/api/types';
import { unidadeDe } from '@/lib/api/unidades';

const LS_CARRINHO = 'b2b-carrinho';

export type CartItem = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  marca: string | null;
  /** codvol escolhido; preço, passo e quantidade são desta unidade. */
  unidade: string | null;
  imagem: string | null;
  preco: number | null;
  /** Preço de tabela quando o item está em promoção; ver Produto. */
  preco_original?: number | null;
  agrupamento_minimo: number | null;
  quantidade: number;
  /** Unidades do produto, para trocar na linha. Ausente em carrinho antigo (= padrão). */
  unidades?: UnidadeVenda[];
  /**
   * Preço unitário combinado pelo vendedor, na unidade da linha. Vazio = o
   * preço do ERP. Trocar a unidade limpa.
   */
  preco_ajustado?: number | null;
};

export type CartSnapshot = {
  uuid: string;
  revisao: number;
  itens: CartItem[];
};

export type CartContextValue = CartSnapshot & {
  hydrated: boolean;
  add: (produto: Produto, quantidade?: number) => void;
  remove: (codprod: number) => void;
  setQty: (codprod: number, quantidade: number) => void;
  /** Quantidade absoluta. 0 tira o item. Cria linha se ainda não existe. */
  setItem: (produto: Produto, quantidade: number) => void;
  /** Troca a unidade da linha, convertendo a quantidade pelo fator. */
  setUnidade: (codprod: number, codvol: string) => void;
  /** Preço combinado pelo vendedor; nulo volta ao preço do ERP. */
  setPreco: (codprod: number, preco: number | null) => void;
  qtyOf: (codprod: number) => number;
  clear: () => void;
  /**
   * Outro cliente: mantém os itens com o preço da tabela dele (`produtos`,
   * já consultados para o novo cliente) e começa outro rascunho (uuid novo).
   */
  trocarCliente: (produtos: Produto[]) => void;
  subtotal: number;
  /** Quantidade de linhas (badge do header). */
  count: number;
};

const CartContext = createContext<CartContextValue | null>(null);

function vazio(): CartSnapshot {
  return { uuid: uuidv4(), revisao: 1, itens: [] };
}

function lerStorage(): CartSnapshot {
  try {
    const raw = localStorage.getItem(LS_CARRINHO);
    if (!raw) return vazio();
    const parsed = JSON.parse(raw) as Partial<CartSnapshot>;
    if (!parsed.uuid || !Array.isArray(parsed.itens)) return vazio();
    return {
      uuid: parsed.uuid,
      revisao: Number(parsed.revisao) || 1,
      itens: parsed.itens,
    };
  } catch {
    return vazio();
  }
}

function gravar(snapshot: CartSnapshot) {
  try {
    localStorage.setItem(LS_CARRINHO, JSON.stringify(snapshot));
  } catch {
    // quota — o carrinho continua na memória desta aba.
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CartSnapshot>(vazio);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setState(lerStorage());
    setHydrated(true);
  }, []);

  const commit = useCallback((updater: (prev: CartSnapshot) => CartSnapshot) => {
    setState((prev) => {
      const next = updater(prev);
      gravar(next);
      return next;
    });
  }, []);

  const add = useCallback(
    (produto: Produto, quantidade?: number) => {
      commit((prev) => {
        const agrup = produto.agrupamento_minimo;
        const qtdNova = normalizar(
          quantidade ?? minimo(agrup),
          agrup,
        );
        const i = prev.itens.findIndex((it) => it.codprod === produto.codprod);
        const linha: CartItem = {
          codprod: produto.codprod,
          descrprod: produto.descrprod,
          referencia: produto.referencia,
          marca: produto.marca,
          unidade: produto.unidade,
          imagem: produto.imagem,
          preco: produto.preco ?? null,
          preco_original: produto.preco_original ?? null,
          agrupamento_minimo: agrup,
          quantidade: qtdNova,
          unidades: produto.unidades,
        };
        // Outra unidade troca a linha: não se somam PC com CX.
        const mesmaUnidade = i >= 0 && prev.itens[i].unidade === produto.unidade;
        const itens =
          i >= 0
            ? prev.itens.map((it, idx) =>
                idx !== i
                  ? it
                  : !mesmaUnidade
                    ? linha
                    : {
                        ...it,
                        quantidade: normalizar(it.quantidade + qtdNova, agrup),
                        preco: produto.preco ?? it.preco,
                        preco_original:
                          produto.preco != null ? produto.preco_original : it.preco_original,
                        unidades: produto.unidades ?? it.unidades,
                      },
              )
            : [...prev.itens, linha];
        return { ...prev, revisao: prev.revisao + 1, itens };
      });
    },
    [commit],
  );

  const remove = useCallback(
    (codprod: number) => {
      commit((prev) => ({
        ...prev,
        revisao: prev.revisao + 1,
        itens: prev.itens.filter((it) => it.codprod !== codprod),
      }));
    },
    [commit],
  );

  const setQty = useCallback(
    (codprod: number, quantidade: number) => {
      commit((prev) => {
        if (quantidade <= 0) {
          return {
            ...prev,
            revisao: prev.revisao + 1,
            itens: prev.itens.filter((it) => it.codprod !== codprod),
          };
        }
        const itens = prev.itens.map((it) =>
          it.codprod === codprod
            ? {
                ...it,
                quantidade: normalizar(quantidade, it.agrupamento_minimo),
              }
            : it,
        );
        return { ...prev, revisao: prev.revisao + 1, itens };
      });
    },
    [commit],
  );

  const setItem = useCallback(
    (produto: Produto, quantidade: number) => {
      commit((prev) => {
        const agrup = produto.agrupamento_minimo;
        if (quantidade <= 0) {
          return {
            ...prev,
            revisao: prev.revisao + 1,
            itens: prev.itens.filter((it) => it.codprod !== produto.codprod),
          };
        }
        const qtd = normalizar(quantidade, agrup);
        const i = prev.itens.findIndex((it) => it.codprod === produto.codprod);
        const linha: CartItem = {
          codprod: produto.codprod,
          descrprod: produto.descrprod,
          referencia: produto.referencia,
          marca: produto.marca,
          unidade: produto.unidade,
          imagem: produto.imagem,
          preco: produto.preco ?? null,
          preco_original: produto.preco_original ?? null,
          agrupamento_minimo: agrup,
          quantidade: qtd,
          unidades: produto.unidades,
        };
        const itens =
          i >= 0
            ? prev.itens.map((it, idx) => (idx === i
                ? produto.preco != null
                  ? linha
                  : { ...linha, preco: it.preco, preco_original: it.preco_original }
                : it))
            : [...prev.itens, linha];
        return { ...prev, revisao: prev.revisao + 1, itens };
      });
    },
    [commit],
  );

  const setUnidade = useCallback(
    (codprod: number, codvol: string) => {
      commit((prev) => {
        const itens = prev.itens.map((it) => {
          if (it.codprod !== codprod || it.unidade === codvol) return it;
          const nova = unidadeDe(it.unidades, codvol);
          if (!nova || nova.codvol !== codvol) return it;
          const fatorAtual = unidadeDe(it.unidades, it.unidade)?.fator ?? 1;
          const agrup = nova.passo > 1 ? nova.passo : null;
          return {
            ...it,
            unidade: nova.codvol,
            preco: nova.preco ?? null,
            preco_original: nova.preco_original ?? null,
            agrupamento_minimo: agrup,
            // 10 PC → 1 CX; o que não fecha arredonda para cima no passo.
            quantidade: normalizar((it.quantidade * fatorAtual) / nova.fator, agrup),
            // O preço combinado era da unidade antiga.
            preco_ajustado: null,
          };
        });
        return { ...prev, revisao: prev.revisao + 1, itens };
      });
    },
    [commit],
  );

  const setPreco = useCallback(
    (codprod: number, preco: number | null) => {
      commit((prev) => ({
        ...prev,
        revisao: prev.revisao + 1,
        itens: prev.itens.map((it) =>
          it.codprod === codprod ? { ...it, preco_ajustado: preco } : it,
        ),
      }));
    },
    [commit],
  );

  const clear = useCallback(() => {
    const next = vazio();
    gravar(next);
    setState(next);
  }, []);

  const trocarCliente = useCallback(
    (produtos: Produto[]) => {
      const porCodigo = new Map(produtos.map((p) => [p.codprod, p]));
      commit((prev) => ({
        // Rascunho no ERP é do cliente anterior: com o mesmo uuid a API
        // devolveria aquele pedido.
        ...vazio(),
        itens: prev.itens.map((it) => {
          const p = porCodigo.get(it.codprod);
          if (!p) return it;
          const u = unidadeDe(p.unidades, it.unidade);
          const padrao = !u || u.padrao;
          return {
            ...it,
            preco: (padrao ? p.preco : u.preco) ?? null,
            preco_original: (padrao ? p.preco_original : u.preco_original) ?? null,
            unidades: p.unidades ?? it.unidades,
          };
        }),
      }));
    },
    [commit],
  );

  const subtotal = useMemo(
    () =>
      state.itens.reduce(
        (acc, it) => acc + (it.preco_ajustado ?? it.preco ?? 0) * it.quantidade,
        0,
      ),
    [state.itens],
  );

  const qtyOf = useCallback(
    (codprod: number) =>
      state.itens.find((it) => it.codprod === codprod)?.quantidade ?? 0,
    [state.itens],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      ...state,
      hydrated,
      add,
      remove,
      setQty,
      setItem,
      setUnidade,
      setPreco,
      qtyOf,
      clear,
      trocarCliente,
      subtotal,
      count: state.itens.length,
    }),
    [
      state,
      hydrated,
      add,
      remove,
      setQty,
      setItem,
      setUnidade,
      setPreco,
      qtyOf,
      clear,
      trocarCliente,
      subtotal,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart deve ser usado dentro de CartProvider');
  }
  return ctx;
}
