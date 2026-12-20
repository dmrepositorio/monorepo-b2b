'use client';

import { useState } from 'react';
import { useMarca } from '@/features/marca/marca-provider';
import Link from 'next/link';
import { Heart } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';
import { minimo } from '@/lib/api/qty';
import type { Produto } from '@/lib/api/types';
import { useAdicionarAoCarrinho } from '@/features/cart/use-adicionar';
import { useCart } from '@/features/cart/cart-provider';
import { useSession } from '@/features/auth/session-provider';
import { Price } from '@/components/ui/Price';
import { QtyStepper } from '@/components/ui/QtyStepper';
import { ProductImage } from './ProductImage';
import { SimilaresStrip } from './Similares';

export type ProductCardProps = {
  produto: Produto;
  className?: string;
};

export function ProductCard({ produto, className }: ProductCardProps) {
  const { adicionar, adicionado, logado } = useAdicionarAoCarrinho();
  const { qtyOf, itens } = useCart();
  const { logado: temSessao } = useSession();
  const qtyCart = qtyOf(produto.codprod);
  const unidadeCart = itens.find((it) => it.codprod === produto.codprod)?.unidade;
  const [qtyLocal, setQtyLocal] = useState(() => minimo(produto.agrupamento_minimo));
  // O seletor só escolhe a quantidade; quem põe no pedido é o botão.
  const qty = qtyLocal;
  const [similares, setSimilares] = useState(false);
  const marca = produto.marca?.trim();
  const { nome: nomeLoja } = useMarca();
  const unidade = produto.unidade?.trim();
  const ref = produto.referencia?.trim();

  return (
    <article
      className={cn(
        'relative flex h-full flex-col rounded-[20px] bg-white px-5 pb-5 pt-4 shadow-[0_10px_32px_rgba(17,19,24,.06)]',
        className,
      )}
    >
      <button
        type="button"
        aria-label="Favoritos"
        className="absolute right-4 top-4 z-10 flex h-8 w-8 items-center justify-center text-[#c4c8ce] transition hover:text-ink"
      >
        <Heart size={20} />
      </button>

      <Link href={`/produto/${produto.codprod}`} className="block">
        <ProductImage
          src={produto.imagem}
          alt={produto.descrprod ?? `Produto ${produto.codprod}`}
          size="card"
          className="h-[220px] bg-white"
        />
        <p className="mt-4 text-[13px] font-semibold tracking-tight text-ink">
          {marca || nomeLoja}
        </p>
        <div className="mt-1 min-h-[28px]">
          {temSessao && produto.preco != null ? (
            <Price
              value={produto.preco}
              original={produto.preco_original}
              suffix={unidade ? `/${unidade}` : undefined}
              className="text-[22px] font-extrabold"
            />
          ) : (
            <span className="text-[15px] font-bold text-ink-2">Entrar para ver preço</span>
          )}
        </div>
        <p className="mt-2 line-clamp-2 min-h-[40px] text-[13px] leading-snug text-[#8a8f98]">
          {produto.descrprod ?? '—'}
        </p>
      </Link>

      {temSessao && (unidade || ref) ? (
        <div className="mt-3">
          <p className="text-[12px] font-semibold text-ink">Disponível</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {unidade ? (
              <span className="rounded-pill border border-line px-3 py-1 text-[12px] font-semibold text-ink-2">
                {unidade}
              </span>
            ) : null}
            {ref ? (
              <span className="rounded-pill border border-line px-3 py-1 text-[12px] font-semibold text-ink-2">
                {ref}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="mt-auto flex flex-col gap-2 pt-4">
        <div className="flex items-center gap-2">
          <QtyStepper
            size="card"
            value={qty}
            agrupamentoMinimo={produto.agrupamento_minimo}
            onChange={setQtyLocal}
          />
          <button
            type="button"
            onClick={() => adicionar(produto, qty)}
            className="flex h-[38px] min-w-0 flex-1 items-center justify-center rounded-[10px] border border-line text-[12px] font-bold text-ink transition hover:border-disabled"
          >
            {adicionado ? 'Adicionado' : 'Adicionar'}
          </button>
        </div>
        <button
          type="button"
          onClick={() => adicionar(produto, qty)}
          className="flex h-[38px] w-full items-center justify-center rounded-[10px] bg-accent text-[12px] font-bold text-white transition hover:brightness-[.94]"
        >
          {logado ? 'Comprar' : 'Entrar'}
        </button>
        {logado && qtyCart > 0 ? (
          <p className="text-center text-[12px] font-extrabold text-success">
            No pedido: {qtyCart}
            {unidadeCart ? ` ${unidadeCart}` : ''}
          </p>
        ) : null}
        <button
          type="button"
          onClick={() => setSimilares((v) => !v)}
          className="text-[12px] font-semibold text-accent"
        >
          {similares ? 'Ocultar similares' : 'Ver similares'}
        </button>
      </div>
      {similares ? (
        <div className="-mx-3 mt-3">
          <SimilaresStrip codprod={produto.codprod} />
        </div>
      ) : null}
    </article>
  );
}
