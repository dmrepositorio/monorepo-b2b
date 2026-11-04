'use client';

import { useState } from 'react';
import { Check, ShoppingCartSimple, X } from '@phosphor-icons/react';
import type { Produto } from '@/lib/api/types';
import { minimo } from '@/lib/api/qty';
import { useAdicionarAoCarrinho } from '@/features/cart/use-adicionar';
import { useCart } from '@/features/cart/cart-provider';
import { QtyStepper } from '@/components/ui/QtyStepper';

/**
 * Pôr no pedido direto da lista, sem abrir o produto.
 *
 * O seletor escolhe quantas peças e "Adicionar" soma essa quantidade ao
 * pedido — clicar de novo soma de novo. O selo mostra quanto já está no
 * pedido; o seletor sozinho não mexe no carrinho.
 */
export function AdicionarAoPedido({
  produto,
  empilhado,
}: {
  produto: Produto;
  /** Card estreito (similares): um embaixo do outro. */
  empilhado?: boolean;
}) {
  const { adicionar, definir, adicionado } = useAdicionarAoCarrinho();
  const { qtyOf, itens } = useCart();
  const noPedido = qtyOf(produto.codprod);
  const unidadeNoPedido = itens.find((it) => it.codprod === produto.codprod)?.unidade;
  const min = minimo(produto.agrupamento_minimo);
  const [qtd, setQtd] = useState(min);

  return (
    <span
      className={
        empilhado ? 'flex flex-col items-stretch gap-1.5' : 'inline-flex flex-wrap items-center gap-2'
      }
    >
      <span className="inline-flex items-center gap-2">
        <QtyStepper
          size="row"
          value={qtd}
          agrupamentoMinimo={produto.agrupamento_minimo}
          onChange={setQtd}
        />
        <button
          type="button"
          onClick={() => adicionar(produto, qtd)}
          className={`inline-flex h-[34px] items-center gap-1.5 rounded-control px-3 text-[12.5px] font-extrabold text-white shadow-accent-sm transition hover:brightness-95 ${
            adicionado ? 'bg-success' : 'bg-accent'
          }`}
        >
          {adicionado ? <Check size={15} weight="bold" /> : <ShoppingCartSimple size={15} weight="bold" />}
          {empilhado ? null : adicionado ? 'Adicionado' : 'Adicionar'}
        </button>
      </span>
      {noPedido > 0 ? (
        <span className="inline-flex w-fit items-center gap-1 rounded-pill bg-success/10 py-1 pl-2.5 pr-1.5 text-[11px] font-extrabold text-success">
          <Check size={12} weight="bold" />
          No pedido: {noPedido}
          {unidadeNoPedido ? ` ${unidadeNoPedido}` : ''}
          <button
            type="button"
            aria-label="Tirar do pedido"
            title="Tirar do pedido"
            onClick={() => definir(produto, 0)}
            className="ml-0.5 rounded-pill p-0.5 text-success hover:bg-success/15"
          >
            <X size={11} weight="bold" />
          </button>
        </span>
      ) : null}
    </span>
  );
}
