'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CaretDown, CaretUp } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';
import type { Produto } from '@/lib/api/types';
import { useAdicionarAoCarrinho } from '@/features/cart/use-adicionar';
import { useCart } from '@/features/cart/cart-provider';
import { Price } from '@/components/ui/Price';
import { QtyStepper } from '@/components/ui/QtyStepper';
import { ProductImage } from './ProductImage';
import { SimilaresStrip } from './Similares';

export type ProductRowProps = {
  produto: Produto;
  className?: string;
};

export function ProductRow({ produto, className }: ProductRowProps) {
  const { definir, logado } = useAdicionarAoCarrinho();
  const { qtyOf } = useCart();
  const [abertos, setAbertos] = useState(false);
  const qty = qtyOf(produto.codprod);
  const unidade = produto.unidade?.trim() || 'UN';
  const total =
    produto.preco == null ? null : produto.preco * (qty === 0 ? 1 : qty);

  return (
    <div className={cn('border-b border-line-soft hover:bg-warm-4', className)}>
      <div className="grid grid-cols-1 items-start gap-3 px-3 py-3 loja:grid-cols-[60px_minmax(0,1fr)]">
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
            {produto.codprod} {produto.descrprod ?? '—'}
          </Link>
          <p className="mt-0.5 font-mono text-[12px] text-muted-2">
            {produto.referencia ?? '—'}
            {produto.marca ? ` · ${produto.marca}` : ''}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="rounded-[6px] bg-warm-2 px-2 py-1 text-[11px] font-bold">
              {unidade}
            </span>
            <span className="rounded-[6px] bg-warm-2 px-2 py-1 text-[11px] font-bold">
              0%
            </span>
            <QtyStepper
              size="row"
              allowZero
              value={qty}
              agrupamentoMinimo={produto.agrupamento_minimo}
              onChange={(q) => definir(produto, q)}
            />
          </div>
          {logado ? (
            <div className="mt-2 flex items-baseline justify-between gap-3">
              <Price value={produto.preco} className="text-[15px]" />
              <Price
                value={total}
                className="text-[15px] font-extrabold text-accent"
              />
            </div>
          ) : null}
          {logado ? (
            <p
              className={`mt-1 text-[12px] font-semibold ${
                produto.disponivel > 0 ? 'text-success' : 'text-muted'
              }`}
            >
              {produto.disponivel > 0
                ? `Estoque ${produto.disponivel}`
                : 'Sem estoque'}
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => setAbertos((v) => !v)}
            className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-semibold text-accent"
          >
            {abertos ? <CaretUp size={14} /> : <CaretDown size={14} />}
            {abertos ? 'Ocultar similares' : 'Ver similares'}
          </button>
        </div>
      </div>
      {abertos ? <SimilaresStrip codprod={produto.codprod} /> : null}
    </div>
  );
}
