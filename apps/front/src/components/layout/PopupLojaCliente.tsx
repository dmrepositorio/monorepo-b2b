'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { BannerPublico } from '@/lib/api/banners';

/** Apenas a imagem do popup, sem borda nem caixa, com botão X no canto superior. */
export function PopupLojaCliente({ banner }: { banner: BannerPublico }) {
  const [aberto, setAberto] = useState(true);

  useEffect(() => {
    if (!aberto) return;
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAberto(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = antes;
      window.removeEventListener('keydown', onKey);
    };
  }, [aberto]);

  if (!aberto) return null;

  const imagem = (
    // eslint-disable-next-line @next/next/no-img-element -- URL assinada do MinIO, muda a cada hora
    <img
      src={banner.url}
      alt={banner.titulo ?? ''}
      className="block max-h-[85vh] max-w-[90vw] w-auto h-auto object-contain"
    />
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={banner.titulo ?? 'Aviso'}
      onClick={() => setAberto(false)}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"
    >
      <div
        className="relative inline-block"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          autoFocus
          aria-label="Fechar"
          onClick={() => setAberto(false)}
          className="absolute right-2 top-2 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white transition hover:bg-black"
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          >
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>

        {banner.link ? (
          <Link href={banner.link} onClick={() => setAberto(false)} className="block">
            {imagem}
          </Link>
        ) : (
          imagem
        )}
      </div>
    </div>
  );
}
