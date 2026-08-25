'use client';

import Link from 'next/link';
import { BotoesFaixa, Faixa, useFaixa } from './carrossel';

/**
 * Marcas parceiras não têm endpoint. Lista estática só para o carrossel
 * existir no layout — não é ranking nem vem do Sankhya.
 */
const MARCAS = [
  'SKF',
  'NGK',
  'Bosch',
  'Monroe',
  'Cofap',
  'Nakata',
  'Dayco',
  'Contitech',
  'Hipper',
  'Sabó',
] as const;

export function CarrosselMarcas() {
  const { ref, ir } = useFaixa(180);

  return (
    <section aria-labelledby="home-marcas">
      <div className="mb-5 flex items-end justify-between gap-4">
        <h2
          id="home-marcas"
          className="text-[24px] font-extrabold tracking-tight text-ink"
        >
          Marcas parceiras
        </h2>
        <BotoesFaixa ir={ir} />
      </div>
      <Faixa faixaRef={ref} className="gap-3">
        {MARCAS.map((nome) => (
          <Link
            key={nome}
            href={`/busca?marca=${encodeURIComponent(nome)}`}
            className="flex h-[76px] w-[150px] shrink-0 items-center justify-center rounded-card border border-line bg-card px-3 text-[14px] font-extrabold uppercase tracking-wide text-ink-2 transition hover:border-line-strong hover:shadow-card"
          >
            {nome}
          </Link>
        ))}
      </Faixa>
    </section>
  );
}
