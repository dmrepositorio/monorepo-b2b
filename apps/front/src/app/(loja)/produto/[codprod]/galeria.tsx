'use client';

import { useState } from 'react';
import { cn } from '@/lib/cn';
import { ProductImage } from '@/components/product/ProductImage';

export function Galeria({
  imagens,
  capa,
  alt,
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
    <div>
      <div className="overflow-hidden rounded-[16px] bg-white">
        <ProductImage src={src} alt={alt} size="pdp" className="min-h-[280px] bg-white" />
      </div>
      {fotos.length > 1 ? (
        <div className="mt-4 grid grid-cols-4 gap-3">
          {fotos.slice(0, 4).map((url, i) => (
            <button
              key={`${url}-${i}`}
              type="button"
              onClick={() => setAtual(i)}
              aria-label={`Foto ${i + 1}`}
              aria-current={i === atual}
              className={cn(
                'overflow-hidden rounded-[10px] border bg-white transition',
                i === atual ? 'border-accent' : 'border-line hover:border-line-strong',
              )}
            >
              <ProductImage src={url} alt="" size="thumb" className="h-14 w-full bg-white" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
