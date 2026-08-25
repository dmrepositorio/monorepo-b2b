'use client';

import { useState } from 'react';
import Link from 'next/link';
import { minimo } from '@/lib/api/qty';
import type { Produto } from '@/lib/api/types';
import { useCart } from '@/features/cart/cart-provider';
import { Pill } from '@/components/ui/Pill';
import { Price } from '@/components/ui/Price';
import { QtyStepper } from '@/components/ui/QtyStepper';

export function CardCompra({
  produto,
  logado,
  preco,
  estoqueFilial,
}: {
  produto: Produto;
  logado: boolean;
  /** Só chega aqui com sessão — senão vaza no payload RSC. */
  preco?: number | null;
  estoqueFilial: string | null;
}) {
  const { add } = useCart();
  const [qty, setQty] = useState(() => minimo(produto.agrupamento_minimo));
  const unidade = produto.unidade?.trim() || 'un';

  return (
    <section className="rounded-card border border-line bg-card p-5 loja:p-6">
      <h1 className="text-[25px] font-extrabold leading-tight tracking-tight text-ink">
        {produto.descrprod ?? `Produto ${produto.codprod}`}
      </h1>
      {/* Favorito omitido: não há endpoint. */}

      <div className="mt-4 flex flex-wrap gap-2">
        <Pill variant="muted" className="h-auto py-1.5 font-mono normal-case tracking-normal">
          Cód. {produto.codprod}
        </Pill>
        {produto.referencia ? (
          <Pill variant="muted" className="h-auto py-1.5 font-mono normal-case tracking-normal">
            {produto.referencia}
          </Pill>
        ) : null}
        {produto.marca ? (
          <Pill variant="default" className="h-auto py-1.5 normal-case tracking-normal">
            {produto.marca}
          </Pill>
        ) : null}
        {/* Similares omitidos: não há campo na API. */}
      </div>

      <p className="mt-4 text-[14px] font-extrabold text-success">
        {produto.disponivel.toLocaleString('pt-BR')} {unidade}
        {estoqueFilial ? (
          <span className="font-semibold text-muted"> · {estoqueFilial}</span>
        ) : null}
      </p>

      <div className="mt-5 min-h-[38px]">
        <Price value={preco} suffix={`/${unidade}`} className="text-[31px]" />
        {/* Linha do Pix omitida: a API não tem desconto e o design chumbou um fator. */}
      </div>

      {logado ? (
        <div className="mt-5 flex items-center gap-3">
          <QtyStepper
            size="pdp"
            value={qty}
            agrupamentoMinimo={produto.agrupamento_minimo}
            onChange={setQty}
          />
          <button
            type="button"
            onClick={() => add(produto, qty)}
            className="flex h-[46px] flex-1 items-center justify-center rounded-[10px] bg-accent text-[14px] font-bold text-white shadow-accent-sm transition hover:bg-accent-hover"
          >
            Adicionar
          </button>
        </div>
      ) : (
        <Link
          href="/entrar"
          className="mt-5 flex h-[46px] items-center justify-center rounded-[10px] bg-accent text-[14px] font-bold text-white shadow-accent-sm transition hover:bg-accent-hover"
        >
          Entrar para comprar
        </Link>
      )}
    </section>
  );
}
