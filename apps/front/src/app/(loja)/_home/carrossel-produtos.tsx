'use client';

import { useRef } from 'react';
import Link from 'next/link';
import type { Produto } from '@/lib/api/types';
import { ProductCard } from '@/components/product/ProductCard';
import { BotoesFaixa, Faixa } from './carrossel';

const GAP_PX = 48; // gap-12 (3rem) — mesma folga da Vitrine

export function CarrosselProdutos({
  id,
  titulo,
  produtos,
}: {
  id: string;
  titulo: string;
  produtos: Produto[];
}) {
  const faixaRef = useRef<HTMLDivElement>(null);

  function ir(dir: -1 | 1) {
    const el = faixaRef.current;
    if (!el) return;
    // Avança um conjunto visível completo (3 no desktop, 2 no tablet, 1 no mobile).
    // contentWidth = clientWidth - 16 (px-2 de cada lado).
    el.scrollBy({ left: dir * (el.clientWidth - 16 + GAP_PX), behavior: 'smooth' });
  }

  return (
    <section aria-labelledby={id}>
      <div className="mb-5 flex items-end justify-between gap-4">
        <h2 id={id} className="text-[22px] font-extrabold tracking-tight text-ink">
          {titulo}
        </h2>
        <div className="flex items-center gap-4">
          <Link
            href="/busca"
            className="text-[13px] font-semibold text-accent transition hover:text-accent-ink"
          >
            Ver catálogo
          </Link>
          {produtos.length > 3 ? <BotoesFaixa ir={ir} /> : null}
        </div>
      </div>

      <Faixa
        faixaRef={faixaRef}
        className="-mx-2 snap-x snap-mandatory scroll-px-2 gap-12 px-2 pb-5 pt-1"
      >
        {produtos.map((produto) => (
          <div
            key={produto.codprod}
            className="w-full shrink-0 snap-start sm:w-[calc((100%-3rem)/2)] loja:w-[calc((100%-6rem)/3)]"
          >
            <ProductCard produto={produto} />
          </div>
        ))}
      </Faixa>
    </section>
  );
}
