'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, ShoppingCartSimple } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';
import { minimo } from '@/lib/api/qty';
import type { Produto } from '@/lib/api/types';
import { useAdicionarAoCarrinho } from '@/features/cart/use-adicionar';
import { Price } from '@/components/ui/Price';
import { QtyStepper } from '@/components/ui/QtyStepper';
import { ProductImage } from './ProductImage';

export type ProductRowProps = {
  produto: Produto;
  className?: string;
};

export function ProductRow({ produto, className }: ProductRowProps) {
  const { adicionar, adicionado, logado } = useAdicionarAoCarrinho();
  const [qty, setQty] = useState(() => minimo(produto.agrupamento_minimo));

  return (
    <div
      className={cn(
        'grid grid-cols-1 items-center gap-3 border-b border-line-soft px-3 py-3 hover:bg-warm-4',
        logado
          ? 'loja:grid-cols-[60px_1.7fr_.8fr_.6fr_1.15fr_128px_48px]'
          : 'loja:grid-cols-[60px_1.7fr_.8fr_128px_48px]',
        className,
      )}
    >
      <ProductImage
        src={produto.imagem}
        alt={produto.descrprod ?? `Produto ${produto.codprod}`}
        size="row"
        className="rounded-[8px]"
      />

      <div className="min-w-0">
        <Link
          href={`/produto/${produto.codprod}`}
          className="text-[14px] font-bold leading-snug text-ink hover:text-accent"
        >
          {produto.descrprod ?? '—'}
        </Link>
        {produto.marca ? (
          <p className="mt-0.5 text-[12px] text-muted">{produto.marca}</p>
        ) : null}
      </div>

      <p className="font-mono text-[12.5px] font-medium text-muted-2">
        {produto.referencia ?? '—'}
      </p>

      {logado ? (
        <p className="text-[13px] font-extrabold text-success">
          {produto.disponivel}
        </p>
      ) : null}

      {logado ? (
        <div>
          <Price value={produto.preco} className="text-[16px]" />
        </div>
      ) : null}

      <QtyStepper
        size="row"
        value={qty}
        agrupamentoMinimo={produto.agrupamento_minimo}
        onChange={setQty}
      />

      <button
        type="button"
        aria-label={logado ? 'Adicionar ao carrinho' : 'Entrar para comprar'}
        title={logado ? 'Adicionar ao carrinho' : 'Entrar para comprar'}
        onClick={() => adicionar(produto, qty)}
        className="flex size-[38px] items-center justify-center rounded-[10px] bg-accent text-white shadow-accent-sm transition hover:brightness-[.94]"
      >
        {adicionado ? (
          <Check size={18} weight="bold" />
        ) : (
          <ShoppingCartSimple size={18} weight="bold" />
        )}
      </button>
    </div>
  );
}
