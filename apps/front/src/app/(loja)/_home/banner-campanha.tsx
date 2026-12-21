'use client';

import { useState } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import type { TextosLoja } from '@/lib/api/textos-loja';

/**
 * Campanha não tem endpoint: os slides vêm dos textos da marca (painel ou
 * padrão, ver `textos-loja.ts`), sem preço nem badge de promoção inventados.
 */

export function BannerCampanha({
  textos,
  foto,
}: {
  textos: Pick<TextosLoja, 'slides' | 'destaques'>;
  /**
   * Foto de fundo (peças de linha automotiva, da Social). Falso = o fundo do
   * design system (gradiente `#23272F → #14171C`) com as duas faixas na cor
   * da marca, o mesmo motivo do login.
   */
  foto: boolean;
}) {
  const [atual, setAtual] = useState(0);
  const SLIDES = textos.slides;
  const slide = SLIDES[atual] ?? SLIDES[0];
  if (!slide) return null;

  return (
    <section
      aria-roledescription="carrossel"
      aria-label="Campanha"
      className="relative min-h-[280px] overflow-hidden bg-[#05070d] text-white sm:min-h-[360px] loja:h-[420px] loja:min-h-0"
    >
      {foto ? (
        <div
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,#05070d_0%,rgba(5,7,13,.62)_30%,rgba(5,7,13,.1)_54%,transparent_70%),url('/home-hero.png')] bg-[length:auto,118%] bg-[position:center,88%_40%] bg-no-repeat"
          aria-hidden
        />
      ) : (
        <div
          className="pointer-events-none absolute inset-0 overflow-hidden bg-[linear-gradient(90deg,#23272F,#14171C)]"
          aria-hidden
        >
          <div className="absolute right-[18%] top-[-25%] h-[150%] w-[64px] origin-top bg-accent [transform:skewX(-14deg)]" />
          <div className="absolute right-[calc(18%-28px)] top-[-25%] h-[150%] w-[16px] origin-top bg-accent/50 [transform:skewX(-14deg)]" />
        </div>
      )}
      <div className="container-b2b relative flex h-full flex-col justify-center py-6 sm:py-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/55">
          {slide.eyebrow}
        </p>
        <h1 className="mt-2 max-w-[420px] shrink-0 text-[24px] font-extrabold leading-[1.1] tracking-[-0.03em] sm:mt-3 sm:text-[32px] loja:text-[44px]">
          {slide.titulo}
        </h1>
        <p className="mt-3 line-clamp-2 max-w-[340px] shrink-0 text-[14px] leading-relaxed text-white/70 sm:text-[15px]">
          {slide.texto}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3 sm:mt-6">
          <Link
            href={slide.primaria.href}
            className="inline-flex h-[42px] items-center rounded-pill bg-accent px-[22px] text-[13px] font-bold text-white transition hover:brightness-[.94]"
          >
            {slide.primaria.label}
          </Link>
          <Link
            href={slide.secundaria.href}
            className="inline-flex h-[42px] items-center rounded-pill border border-white/35 px-[18px] text-[13px] font-bold text-white transition hover:bg-white/10"
          >
            {slide.secundaria.label}
          </Link>
        </div>
        <ul className="mt-4 hidden flex-wrap gap-x-6 gap-y-2 text-[12px] text-white/55 sm:mt-7 sm:flex">
          {textos.destaques.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
        <div className="mt-5 flex gap-2 sm:mt-8" role="tablist" aria-label="Slides da campanha">
          {SLIDES.map((s, i) => (
            <button
              key={s.eyebrow}
              type="button"
              role="tab"
              aria-selected={i === atual}
              aria-label={`Slide ${i + 1}`}
              onClick={() => setAtual(i)}
              className={cn(
                'h-2 rounded-pill transition',
                i === atual ? 'w-6 bg-accent' : 'w-2 bg-white/30 hover:bg-white/50',
              )}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
