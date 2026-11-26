'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { BannerPublico } from '@/lib/api/banners';

/** Não fecha sozinho, nem no fundo nem no Esc: só no "Continuar". */
export function PopupLojaCliente({ banner }: { banner: BannerPublico }) {
  const [aberto, setAberto] = useState(true);

  useEffect(() => {
    if (!aberto) return;
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = antes;
    };
  }, [aberto]);

  if (!aberto) return null;

  const imagem = (
    // eslint-disable-next-line @next/next/no-img-element -- URL assinada do MinIO, muda a cada hora
    <img
      src={banner.url}
      alt={banner.titulo ?? ''}
      className="block aspect-square w-full object-cover"
    />
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={banner.titulo ?? 'Aviso'}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
    >
      <div
        className="w-full overflow-hidden rounded-[20px] bg-white shadow-xl"
        style={{ maxWidth: 'min(480px, 75vh)' }}
      >
        {banner.link ? (
          <Link href={banner.link} onClick={() => setAberto(false)}>
            {imagem}
          </Link>
        ) : (
          imagem
        )}
        <div className="p-4">
          <button
            type="button"
            autoFocus
            onClick={() => setAberto(false)}
            className="h-11 w-full rounded-pill bg-accent text-[15px] font-bold text-white transition hover:bg-accent-hover"
          >
            Continuar
          </button>
        </div>
      </div>
    </div>
  );
}
