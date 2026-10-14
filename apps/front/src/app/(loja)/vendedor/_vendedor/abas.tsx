'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/cn';

export type Aba = { href: string; label: string };

/** Abas da área do vendedor — as mesmas do rodapé do app. */
export function AbasVendedor({ abas }: { abas: Aba[] }) {
  const pathname = usePathname();
  return (
    <nav className="mb-6 flex gap-2 overflow-x-auto pb-1">
      {abas.map((aba) => {
        const ativa =
          aba.href === '/vendedor'
            ? pathname === '/vendedor'
            : pathname.startsWith(aba.href);
        return (
          <Link
            key={aba.href}
            href={aba.href}
            className={cn(
              'inline-flex h-control-row shrink-0 items-center rounded-pill px-4 text-[12.5px] font-extrabold tracking-[.06em] transition-colors',
              ativa
                ? 'bg-accent text-white'
                : 'border border-line-strong bg-card text-ink-2 hover:border-disabled',
            )}
          >
            {aba.label}
          </Link>
        );
      })}
    </nav>
  );
}
