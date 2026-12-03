'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Warning } from '@phosphor-icons/react';
import { v4 as uuidv4 } from 'uuid';
import { apiClient } from '@/lib/api/client';
import { minimo, normalizar } from '@/lib/api/qty';
import type { Produto, UnidadeVenda } from '@/lib/api/types';
import { unidadeDe } from '@/lib/api/unidades';
import { useSession } from '@/features/auth/session-provider';
import { ehVendedor } from '@/features/auth/vendedor';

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
  /**
   * Adiciona ao carrinho conferindo se já existe item igual ou semelhante
   * (TGFPAL) para sessões de vendedor — pede confirmação antes de somar.
   */
  adicionarComAviso: (produto: Produto, quantidade?: number) => Promise<boolean>;
  /** Inclusão em lote com uma única confirmação se houver item já no carrinho. */
  adicionarLoteComAviso: (itens: { produto: Produto; quantidade: number }[]) => Promise<boolean>;
  remove: (codprod: number) => void;
  setQty: (codprod: number, quantidade: number) => void;
  /** Quantidade absoluta. 0 tira o item. Cria linha se ainda não existe. */
  setItem: (produto: Produto, quantidade: number) => void;
  /** Troca a unidade da linha, convertendo a quantidade pelo fator. */
  setUnidade: (codprod: number, codvol: string) => void;
  /** Preço combinado pelo vendedor; nulo volta ao preço do ERP. */
  setPreco: (codprod: number, preco: number | null) => void;
  /**
   * Avança a revisão persistida do carrinho para pelo menos `minima` (ou +1 se
   * omitida), sem alterar os itens. Usado quando o checkout refaz o rascunho no
   * servidor para que a revisão sobreviva a reload no storage do carrinho.
   */
  sincronizarRevisao: (minima?: number) => number;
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

type AvisoDuplicado = {
  tipo: 'igual' | 'semelhante';
  produto: Produto;
  conflitos: CartItem[];
  resolver: (confirmado: boolean) => void;
};

export function CartProvider({ children }: { children: ReactNode }) {
  const { sessao } = useSession();
  const vendedor = ehVendedor(sessao);
  const [state, setState] = useState<CartSnapshot>(vazio);
  const [hydrated, setHydrated] = useState(false);
  const [aviso, setAviso] = useState<AvisoDuplicado | null>(null);
  const snapshotRef = useRef<CartSnapshot>(state);
  snapshotRef.current = state;
  const itensRef = useRef<CartItem[]>(state.itens);
  itensRef.current = state.itens;
  const similaresCacheRef = useRef<Map<number, Set<number>>>(new Map());

  useEffect(() => {
    const loaded = lerStorage();
    snapshotRef.current = loaded;
    setState(loaded);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!aviso) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        aviso?.resolver(false);
        setAviso(null);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aviso]);

  const commit = useCallback((updater: (prev: CartSnapshot) => CartSnapshot) => {
    setState((prev) => {
      const next = updater(prev);
      snapshotRef.current = next;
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
    snapshotRef.current = next;
    gravar(next);
    setState(next);
  }, []);

  const sincronizarRevisao = useCallback((minima?: number): number => {
    const atual = snapshotRef.current;
    const alvo =
      typeof minima === 'number' && Number.isFinite(minima)
        ? Math.max(atual.revisao, Math.floor(minima))
        : atual.revisao + 1;
    if (alvo <= atual.revisao) return atual.revisao;
    const next: CartSnapshot = { ...atual, revisao: alvo };
    snapshotRef.current = next;
    gravar(next);
    setState((prev) => {
      if (prev.uuid !== atual.uuid) return prev;
      const revisaoFinal = Math.max(prev.revisao, alvo);
      if (revisaoFinal === prev.revisao) return prev;
      const atualizado: CartSnapshot = { ...prev, revisao: revisaoFinal };
      snapshotRef.current = atualizado;
      gravar(atualizado);
      return atualizado;
    });
    return alvo;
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

  const buscarSimilares = useCallback(async (codprod: number): Promise<Set<number>> => {
    const cache = similaresCacheRef.current;
    const salvo = cache.get(codprod);
    if (salvo) return salvo;
    try {
      const r = await apiClient<{ codigos: number[] }>(
        `/products/${codprod}/similares/codigos`,
      );
      const set = new Set((r.codigos ?? []).map(Number).filter(Number.isFinite));
      cache.set(codprod, set);
      return set;
    } catch {
      return new Set();
    }
  }, []);

  const pedirConfirmacao = useCallback(
    (tipo: 'igual' | 'semelhante', produto: Produto, conflitos: CartItem[]) =>
      new Promise<boolean>((resolver) => {
        setAviso({ tipo, produto, conflitos, resolver });
      }),
    [],
  );

  const adicionarComAviso = useCallback(
    async (produto: Produto, quantidade?: number): Promise<boolean> => {
      const atuais = itensRef.current;
      if (!vendedor || atuais.length === 0) {
        add(produto, quantidade);
        return true;
      }

      const igual = atuais.find((it) => it.codprod === produto.codprod);
      if (igual) {
        const ok = await pedirConfirmacao('igual', produto, [igual]);
        if (!ok) return false;
        add(produto, quantidade);
        return true;
      }

      const cache = similaresCacheRef.current;
      let semelhantes = atuais.filter(
        (it) => it.codprod !== produto.codprod && cache.get(it.codprod)?.has(produto.codprod),
      );
      if (semelhantes.length === 0) {
        const codigos = await buscarSimilares(produto.codprod);
        const maisRecentes = itensRef.current;
        semelhantes = maisRecentes.filter(
          (it) => it.codprod !== produto.codprod && codigos.has(it.codprod),
        );
      }

      if (semelhantes.length > 0) {
        const ok = await pedirConfirmacao('semelhante', produto, semelhantes);
        if (!ok) return false;
      }

      add(produto, quantidade);
      return true;
    },
    [vendedor, add, buscarSimilares, pedirConfirmacao],
  );

  const adicionarLoteComAviso = useCallback(
    async (novos: { produto: Produto; quantidade: number }[]): Promise<boolean> => {
      if (novos.length === 0) return true;
      const atuais = itensRef.current;
      if (vendedor && atuais.length > 0) {
        const codigos = new Set(novos.map((n) => n.produto.codprod));
        const repetidos = atuais.filter((it) => codigos.has(it.codprod));
        if (repetidos.length > 0) {
          const ok = await pedirConfirmacao('igual', novos[0].produto, repetidos);
          if (!ok) return false;
        }
      }
      for (const n of novos) add(n.produto, n.quantidade);
      return true;
    },
    [vendedor, add, pedirConfirmacao],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      ...state,
      hydrated,
      add,
      adicionarComAviso,
      adicionarLoteComAviso,
      remove,
      setQty,
      setItem,
      setUnidade,
      setPreco,
      sincronizarRevisao,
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
      adicionarComAviso,
      adicionarLoteComAviso,
      remove,
      setQty,
      setItem,
      setUnidade,
      setPreco,
      sincronizarRevisao,
      qtyOf,
      clear,
      trocarCliente,
      subtotal,
    ],
  );

  function responderAviso(confirmado: boolean) {
    if (!aviso) return;
    const { resolver } = aviso;
    setAviso(null);
    resolver(confirmado);
  }

  return (
    <CartContext.Provider value={value}>
      {children}
      {aviso ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="aviso-duplicado-titulo"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/45 px-4"
          onClick={() => responderAviso(false)}
        >
          <div
            className="w-full max-w-[440px] rounded-card border border-line bg-card p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                <Warning size={22} weight="fill" />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="aviso-duplicado-titulo"
                  className="text-[16px] font-extrabold text-ink"
                >
                  Confirmação
                </h2>
                <p className="mt-1 text-[13.5px] font-semibold text-ink-2">
                  {aviso.tipo === 'igual'
                    ? aviso.conflitos.length > 1
                      ? `O carrinho já possui ${aviso.conflitos.length} itens desta lista.`
                      : 'O carrinho já possui este item.'
                    : 'O carrinho já possui um item semelhante.'}
                </p>
              </div>
            </div>

            <ul className="mt-3 max-h-[160px] space-y-1.5 overflow-y-auto rounded-control border border-line-soft bg-warm-4 p-2.5 text-[12px] text-ink-2">
              {aviso.conflitos.map((it) => (
                <li key={it.codprod} className="leading-snug">
                  <span className="font-mono font-bold text-accent">#{it.codprod}</span>{' '}
                  <span className="font-semibold text-ink">{it.descrprod ?? `Produto ${it.codprod}`}</span>
                  {it.marca ? <span className="text-muted"> · {it.marca}</span> : null}
                  <span className="font-semibold text-success">
                    {' '}
                    ({it.quantidade} {it.unidade?.trim() || 'UN'})
                  </span>
                </li>
              ))}
            </ul>

            <p className="mt-3 text-[13px] text-muted">
              Deseja continuar e adicionar o item?
            </p>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => responderAviso(false)}
                className="inline-flex h-control items-center rounded-control border border-line px-4 text-[13px] font-bold text-ink-2 transition hover:bg-warm-2"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => responderAviso(true)}
                className="inline-flex h-control items-center rounded-control bg-accent px-5 text-[13px] font-extrabold text-white shadow-accent-sm transition hover:brightness-95"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart deve ser usado dentro de CartProvider');
  }
  return ctx;
}
