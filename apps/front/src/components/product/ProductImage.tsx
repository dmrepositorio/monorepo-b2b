'use client';

import { useState } from 'react';
import { cn } from '@/lib/cn';

export type ProductImageProps = {
  src: string | null | undefined;
  alt: string;
  /** card: 150px (home); row: 52px (tabela); thumb: 66px; pdp: área maior. */
  size?: 'card' | 'row' | 'thumb' | 'pdp' | 'cart';
  className?: string;
};

const BOX: Record<NonNullable<ProductImageProps['size']>, string> = {
  card: 'h-[150px] w-full',
  row: 'size-[52px]',
  thumb: 'size-[66px]',
  cart: 'size-[60px]',
  pdp: 'min-h-[440px] w-full',
};

/**
 * Slot de imagem. Nulo é o caso comum (~66% dos produtos) — mostra o
 * placeholder quente, não um estado de erro. Foto que não abre também cai nele.
 */
export function ProductImage({
  src,
  alt,
  size = 'card',
  className,
}: ProductImageProps) {
  const [falhou, setFalhou] = useState<string | null>(null);

  return (
    <div
      className={cn(
        'relative flex items-center justify-center overflow-hidden bg-warm-5',
        BOX[size],
        className,
      )}
    >
      {src && src !== falhou ? (
        // img comum: ~66% das capas são nulas; next/image no placeholder
        // não ajuda, e o host do S3 às vezes muda de bucket.
        <img
          // O erro pode acontecer antes da hidratação, sem disparar o onError.
          ref={(img) => {
            if (img?.complete && img.naturalWidth === 0 && img.currentSrc) {
              setFalhou(src);
            }
          }}
          src={src}
          alt={alt}
          loading="lazy"
          onError={() => setFalhou(src)}
          className="max-h-full max-w-full object-contain"
        />
      ) : (
        <PlaceholderIcon size={size === 'card' || size === 'pdp' ? 36 : 22} />
      )}
    </div>
  );
}

function PlaceholderIcon({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      className="text-disabled"
      aria-hidden
    >
      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
      <path d="M3.3 7 12 12l8.7-5" />
      <path d="M12 22V12" />
    </svg>
  );
}
