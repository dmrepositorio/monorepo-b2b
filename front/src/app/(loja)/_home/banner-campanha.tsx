'use client';

import { useState } from 'react';
import Link from 'next/link';
import { FlagCheckered } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';

/**
 * Campanha não tem endpoint — os slides são copy da marca, sem preço
 * nem badge de promoção inventados.
 */
const SLIDES = [
  {
    eyebrow: 'Catálogo B2B',
    titulo: 'Peça hoje,\nreceba amanhã',
    texto: 'Linha leve, pesada e moto para abastecer o estoque do seu varejo.',
    primaria: { href: '/busca', label: 'Ver catálogo' },
    secundaria: { href: '/entrar', label: 'Criar conta PJ' },
  },
  {
    eyebrow: 'Para o varejo',
    titulo: 'O que falta\nna prateleira',
    texto: 'Busque por código, aplicação ou descrição. O preço da sua tabela só entra depois do login.',
    primaria: { href: '/busca', label: 'Buscar produtos' },
    secundaria: { href: '/entrar', label: 'Entrar' },
  },
] as const;

export function BannerCampanha() {
  const [atual, setAtual] = useState(0);
  const slide = SLIDES[atual] ?? SLIDES[0];

  return (
    <section
      aria-roledescription="carrossel"
      aria-label="Campanha"
      className="grid min-h-[330px] overflow-hidden rounded-card-lg bg-gradient-to-br from-[#23272F] to-dark-2 text-white loja:grid-cols-[1.05fr_0.95fr]"
    >
      <div className="flex flex-col justify-center px-8 py-10 loja:px-12">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.20em] text-accent">
          {slide.eyebrow}
        </p>
        <h1 className="mt-3 whitespace-pre-line text-[36px] font-black italic uppercase leading-[1.05] tracking-[-0.01em] loja:text-[44px]">
          {slide.titulo}
        </h1>
        <p className="mt-4 max-w-md text-[14px] leading-relaxed text-white/70">
          {slide.texto}
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link
            href={slide.primaria.href}
            className="inline-flex h-12 items-center rounded-control bg-accent px-5 text-[13px] font-bold text-white shadow-accent transition hover:bg-accent-hover"
          >
            {slide.primaria.label}
          </Link>
          <Link
            href={slide.secundaria.href}
            className="inline-flex h-12 items-center rounded-control border border-white/20 px-5 text-[13px] font-bold text-white transition hover:bg-white/10"
          >
            {slide.secundaria.label}
          </Link>
        </div>
        <div className="mt-8 flex gap-2" role="tablist" aria-label="Slides da campanha">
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

      <div
        className="relative hidden items-center justify-center loja:flex"
        aria-hidden
      >
        <span className="absolute inset-8 rounded-card-lg border border-white/10" />
        <FlagCheckered
          size={180}
          weight="fill"
          className="text-white/10"
        />
      </div>
    </section>
  );
}
