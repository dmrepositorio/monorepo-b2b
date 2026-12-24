'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CaretLeft, CaretRight, Pause, Play } from '@phosphor-icons/react';
import type { BannerPublico } from '@/lib/api/banners';
import { cn } from '@/lib/cn';

/**
 * Vitrine rotativa do topo da home: as artes do painel (Banners → "Home —
 * banner principal"), 1920 × 600 no computador e 1080 × 810 no celular.
 *
 * Gira sozinha no tempo escolhido no painel. Para com o mouse em cima, com o
 * foco dentro, com a aba escondida e no botão de pausa; com "reduzir
 * movimento" no sistema já começa parada. A arte nunca é cortada pela tela: o
 * recorte é o que foi feito no painel, e a prévia de lá segue esta proporção.
 */
export function CarrosselBanners({
  banners,
  segundos,
}: {
  banners: BannerPublico[];
  segundos: number;
}) {
  const [atual, setAtual] = useState(0);
  const [parado, setParado] = useState(false);
  const [sobre, setSobre] = useState(false);
  const [foco, setFoco] = useState(false);
  const [escondida, setEscondida] = useState(false);
  const toque = useRef<number | null>(null);
  const total = banners.length;
  const varios = total > 1;
  const girando = varios && !parado && !sobre && !foco && !escondida;

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setParado(true);
    const ver = () => setEscondida(document.hidden);
    document.addEventListener('visibilitychange', ver);
    return () => document.removeEventListener('visibilitychange', ver);
  }, []);

  // `atual` na lista: trocar na mão recomeça a contagem da arte que entrou.
  useEffect(() => {
    if (!girando) return;
    const t = setTimeout(() => setAtual((i) => (i + 1) % total), segundos * 1000);
    return () => clearTimeout(t);
  }, [girando, atual, total, segundos]);

  const ir = (i: number) => setAtual((i + total) % total);
  const seta =
    'absolute top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white transition hover:bg-black/75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white sm:flex';

  return (
    <section
      aria-roledescription="carrossel"
      aria-label="Destaques"
      className="relative bg-dark"
      onMouseEnter={() => setSobre(true)}
      onMouseLeave={() => setSobre(false)}
      onFocus={(e) => {
        // Só foco de teclado: clicar numa bolinha não pode travar a vitrine.
        if (e.target.matches(':focus-visible')) setFoco(true);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFoco(false);
      }}
      onTouchStart={(e) => {
        toque.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const inicio = toque.current;
        toque.current = null;
        const andou = inicio === null ? 0 : (e.changedTouches[0]?.clientX ?? inicio) - inicio;
        if (varios && Math.abs(andou) > 40) ir(atual + (andou < 0 ? 1 : -1));
      }}
    >
      <div className="relative mx-auto max-w-[1920px]">
        <div className="grid items-center overflow-hidden" aria-live={girando ? 'off' : 'polite'}>
          {banners.map((b, i) => {
            const ativa = i === atual;
            const arte = (
              <picture>
                {b.url_celular ? (
                  <source media="(max-width: 639px)" srcSet={b.url_celular} width={1080} height={810} />
                ) : null}
                <img
                  src={b.url}
                  alt={b.titulo ?? ''}
                  width={1920}
                  height={600}
                  fetchPriority={i === 0 ? 'high' : 'low'}
                  className="block h-auto w-full"
                />
              </picture>
            );
            return (
              <div
                key={b.id}
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} de ${total}${b.titulo ? `: ${b.titulo}` : ''}`}
                aria-hidden={!ativa}
                inert={!ativa}
                className={cn(
                  'col-start-1 row-start-1 transition-opacity duration-500 motion-reduce:transition-none',
                  ativa ? 'opacity-100' : 'pointer-events-none opacity-0',
                )}
              >
                {b.link ? (
                  <Link
                    href={b.link}
                    aria-label={b.titulo ?? `Abrir o destaque ${i + 1}`}
                    className="block focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
                  >
                    {arte}
                  </Link>
                ) : (
                  arte
                )}
              </div>
            );
          })}
        </div>

        {varios ? (
          <>
            <button type="button" aria-label="Destaque anterior" onClick={() => ir(atual - 1)} className={cn(seta, 'left-4')}>
              <CaretLeft size={22} weight="bold" aria-hidden />
            </button>
            <button type="button" aria-label="Próximo destaque" onClick={() => ir(atual + 1)} className={cn(seta, 'right-4')}>
              <CaretRight size={22} weight="bold" aria-hidden />
            </button>
          </>
        ) : null}
      </div>

      {/* Embaixo da arte, e não em cima: bolinha sobre foto clara some, e no
          celular cobriria o texto da campanha. */}
      {varios ? (
        <div className="flex items-center justify-center gap-1 py-1">
          {banners.map((b, i) => (
            <button
              key={b.id}
              type="button"
              aria-label={`Destaque ${i + 1}`}
              aria-current={i === atual}
              onClick={() => setAtual(i)}
              className="group flex h-8 min-w-6 items-center justify-center px-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              <span
                className={cn(
                  'block h-2 rounded-pill transition-all',
                  i === atual ? 'w-6 bg-white' : 'w-2 bg-white/50 group-hover:bg-white/80',
                )}
              />
            </button>
          ))}
          <button
            type="button"
            aria-label={parado ? 'Girar os destaques' : 'Parar os destaques'}
            onClick={() => setParado((v) => !v)}
            className="ml-1 flex h-8 w-8 items-center justify-center text-white/80 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          >
            {parado ? <Play size={16} weight="fill" aria-hidden /> : <Pause size={16} weight="fill" aria-hidden />}
          </button>
        </div>
      ) : null}
    </section>
  );
}
