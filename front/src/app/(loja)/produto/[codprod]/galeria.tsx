'use client';

import { useState } from 'react';
import { cn } from '@/lib/cn';
import { ProductImage } from '@/components/product/ProductImage';
import { Pill } from '@/components/ui/Pill';

export function Galeria({
  imagens,
  capa,
  alt,
  marca,
}: {
  imagens: string[];
  capa: string | null;
  alt: string;
  marca: string | null;
}) {
  const fotos = imagens.length > 0 ? imagens : capa ? [capa] : [];
  const [atual, setAtual] = useState(0);
  const src = fotos[atual] ?? null;

  return (
    <div className="flex flex-col gap-3 loja:flex-row">
      {fotos.length > 1 ? (
        <div className="flex gap-2 overflow-x-auto loja:w-[66px] loja:flex-col loja:overflow-x-visible">
          {fotos.map((url, i) => (
            <button
              key={`${url}-${i}`}
              type="button"
              onClick={() => setAtual(i)}
              aria-label={`Foto ${i + 1}`}
              aria-current={i === atual}
              className={cn(
                'shrink-0 overflow-hidden rounded-[10px] border-2 transition',
                i === atual
                  ? 'border-accent'
                  : 'border-transparent hover:border-line-strong',
              )}
            >
              <ProductImage src={url} alt="" size="thumb" />
            </button>
          ))}
        </div>
      ) : null}

      <div className="relative min-w-0 flex-1 overflow-hidden rounded-card border border-line bg-card">
        <ProductImage src={src} alt={alt} size="pdp" />
        {marca ? (
          <Pill
            variant="soft"
            className="absolute right-3 top-3 h-auto py-1 text-[10px] tracking-[0.08em]"
          >
            {marca}
          </Pill>
        ) : null}
      </div>
    </div>
  );
}
