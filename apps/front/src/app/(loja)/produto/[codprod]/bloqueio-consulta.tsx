'use client';

import Link from 'next/link';
import { LockKey } from '@phosphor-icons/react';

export function BloqueioConsulta({
  titulo,
  texto,
  next,
}: {
  titulo: string;
  texto: string;
  next: string;
}) {
  return (
    <div className="mt-5 rounded-card border border-line bg-warm-1 px-5 py-8 text-center">
      <LockKey size={22} className="mx-auto text-ink-2" />
      <p className="mt-3 text-[15px] font-extrabold text-ink">{titulo}</p>
      <p className="mt-1 text-[13px] text-ink-2">{texto}</p>
      <Link
        href={`/entrar?next=${encodeURIComponent(next)}`}
        className="mt-4 inline-flex h-11 items-center rounded-pill bg-accent px-5 text-[13px] font-bold text-white transition hover:brightness-[.94]"
      >
        Entrar para consultar
      </Link>
    </div>
  );
}
