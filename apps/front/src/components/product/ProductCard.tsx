'use client';

import { useState } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { minimo } from '@/lib/api/qty';
import type { Produto } from '@/lib/api/types';
import { useAdicionarAoCarrinho } from '@/features/cart/use-adicionar';
import { Price } from '@/components/ui/Price';
import { QtyStepper } from '@/components/ui/QtyStepper';
import { ProductImage } from './ProductImage';

export type ProductCardProps = {
  produto: Produto;
  className?: string;
};

export function ProductCard({ produto, className }: ProductCardProps) {
  const { adicionar, adicionado, logado } = useAdicionarAoCarrinho();
  const [qty, setQty] = useState(() => minimo(produto.agrupamento_minimo));

  return (
    <article
      className={cn(
        'flex h-full flex-col overflow-hidden rounded-card border border-line bg-card p-3 transition hover:shadow-card',
        className,
      )}
    >
      <Link href={`/produto/${produto.codprod}`} className="block">
        <ProductImage
          src={produto.imagem}
          alt={produto.descrprod ?? `Produto ${produto.codprod}`}
          size="card"
          className="rounded-[12px]"
        />
        <p className="mt-3 font-mono text-[10.5px] font-medium text-muted-2">
          {produto.codprod}
          {produto.referencia ? ` · ${produto.referencia}` : ''}
        </p>
        <h3 className="mt-1 line-clamp-2 min-h-[37px] text-[14.5px] font-bold leading-snug text-ink">
          {produto.descrprod ?? '—'}
        </h3>
      </Link>

      <div className="mt-2 flex min-h-[44px] flex-col justify-end">
        <Price value={produto.preco} suffix="/un" className="text-[20px]" />
      </div>

      <div className="mt-auto flex items-center gap-2 pt-3">
        <QtyStepper
          size="card"
          value={qty}
          agrupamentoMinimo={produto.agrupamento_minimo}
          onChange={setQty}
        />
        <button
          type="button"
          onClick={() => adicionar(produto, qty)}
          className="flex h-[38px] flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-accent text-[13px] font-bold text-white shadow-accent-sm transition hover:brightness-[.94]"
        >
          {adicionado ? 'Adicionado' : logado ? 'Comprar' : 'Entrar para comprar'}
        </button>
      </div>
    </article>
  );
}
