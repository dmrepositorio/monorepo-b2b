'use client';

import Link from 'next/link';
import { ArrowRight, MagnifyingGlass } from '@phosphor-icons/react';
import { ProductImage } from '@/components/product/ProductImage';
import type { Sugestao } from './use-sugestoes';

/**
 * Sugestões que caem embaixo da caixa de busca enquanto se digita.
 *
 * Não mostra preço de propósito: a lista serve para achar a peça, e preço
 * depende da tabela do cliente — sai na página do produto. Assim a mesma caixa
 * atende visitante e cliente logado sem dois caminhos.
 *
 * A última linha leva para a busca completa: o dropdown mostra 8, e quem
 * procura "amortecedor" costuma ter centenas.
 */
export function CaixaSugestoes({
  termo,
  itens,
  carregando,
  minimo,
  aoEscolher,
}: {
  termo: string;
  itens: Sugestao[];
  carregando: boolean;
  minimo: number;
  aoEscolher: () => void;
}) {
  const busca = termo.trim();

  if (busca.length < minimo) return null;

  return (
    <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-[12px] border border-line bg-card shadow-float">
      {carregando && itens.length === 0 ? (
        <p className="px-4 py-3 text-[13px] text-muted">Buscando…</p>
      ) : null}

      {!carregando && itens.length === 0 ? (
        <p className="px-4 py-3 text-[13px] text-muted">
          Nada encontrado para “{busca}”.
        </p>
      ) : null}

      {itens.map((p) => (
        <Link
          key={p.codprod}
          href={`/produto/${p.codprod}`}
          onClick={aoEscolher}
          className="flex items-center gap-3 border-b border-line-soft px-3 py-2.5 transition-colors last:border-b-0 hover:bg-warm-4"
        >
          <span className="h-10 w-10 shrink-0 overflow-hidden rounded-[8px] border border-line-soft bg-warm-5">
            <ProductImage
              src={p.imagem}
              alt={p.descrprod ?? `Produto ${p.codprod}`}
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-bold leading-tight text-ink">
              {p.descrprod ?? '—'}
            </span>
            <span className="mt-0.5 block truncate font-mono text-[10px] font-semibold tracking-[.05em] text-muted-2">
              {[p.referencia, p.marca].filter(Boolean).join(' · ') || '—'}
            </span>
          </span>
        </Link>
      ))}

      {itens.length > 0 ? (
        <Link
          href={`/busca?q=${encodeURIComponent(busca)}`}
          onClick={aoEscolher}
          className="flex items-center justify-between gap-2 bg-warm-1 px-4 py-2.5 text-[13px] font-bold text-accent transition-colors hover:bg-warm-2"
        >
          <span className="flex items-center gap-2">
            <MagnifyingGlass size={14} />
            Ver todos os resultados para “{busca}”
          </span>
          <ArrowRight size={14} />
        </Link>
      ) : null}
    </div>
  );
}
