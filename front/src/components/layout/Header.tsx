'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bell,
  CaretDown,
  Eye,
  EyeSlash,
  FlagCheckered,
  ShoppingCartSimple,
  User,
} from '@phosphor-icons/react';
import { cn } from '@/lib/cn';
import { useSession } from '@/features/auth/session-provider';
import { useCart } from '@/features/cart/cart-provider';

const NAV = [
  { href: '/busca', label: 'Categorias', caret: true },
  { href: '/pedidos', label: 'Pedidos' },
  { href: '/financeiro', label: 'Financeiro' },
  { href: '/garantia', label: 'Garantia' },
  { href: '/campanhas', label: 'Campanhas' },
] as const;

export function Header() {
  const pathname = usePathname();
  const { logado, sessao, ocultarPrecos, toggleOcultarPrecos } = useSession();
  const { count, hydrated } = useCart();
  const iniciais = iniciaisDe(sessao?.nomeusu ?? sessao?.customer?.nomeparc);

  return (
    <header className="sticky top-0 z-50 h-auto min-h-header border-b border-line bg-card/94 backdrop-blur-[10px] loja:h-header">
      <div className="mx-auto flex max-w-container flex-col gap-3 px-6 py-3 loja:h-header loja:flex-row loja:items-center loja:gap-6 loja:py-0">
        <Link href="/" className="flex shrink-0 items-center gap-3">
          <span className="flex size-[42px] items-center justify-center rounded-[10px] bg-accent text-white">
            <FlagCheckered size={22} weight="fill" />
          </span>
          <span className="leading-none">
            <span className="block font-black italic text-[20px] uppercase tracking-[-0.01em] text-ink">
              Social
            </span>
            <span className="mt-0.5 block text-[9.5px] font-bold tracking-[0.15em] text-muted-3">
              DISTRIBUIDORA · PEÇAS & ACESSÓRIOS
            </span>
          </span>
        </Link>

        <nav className="flex flex-wrap items-center gap-1 loja:mx-auto">
          {NAV.map((item) => {
            const ativo = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-1 rounded-pill px-3 py-2 text-[13.5px] font-semibold text-ink-2 transition-colors hover:bg-warm-2',
                  ativo && 'bg-warm-2 text-ink',
                )}
              >
                {item.label}
                {'caret' in item && item.caret ? (
                  <CaretDown size={12} weight="bold" />
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 loja:ml-auto">
          {logado ? (
            <>
              <button
                type="button"
                onClick={toggleOcultarPrecos}
                aria-label={ocultarPrecos ? 'Mostrar preços' : 'Ocultar preços'}
                className="flex size-10 items-center justify-center rounded-pill text-ink-2 transition-colors hover:bg-warm-2"
              >
                {ocultarPrecos ? (
                  <EyeSlash size={20} />
                ) : (
                  <Eye size={20} />
                )}
              </button>

              {/* Sino sem badge: não existe endpoint de notificações. */}
              <button
                type="button"
                aria-label="Notificações"
                className="flex size-10 items-center justify-center rounded-pill text-ink-2 transition-colors hover:bg-warm-2"
              >
                <Bell size={20} />
              </button>

              <Link
                href="/carrinho"
                className="relative flex h-10 items-center gap-2 rounded-pill bg-accent px-4 text-[13.5px] font-bold text-white shadow-accent-sm transition hover:bg-accent-hover"
              >
                <ShoppingCartSimple size={18} weight="bold" />
                Carrinho
                {hydrated && count > 0 ? (
                  <span className="rounded-pill bg-white/25 px-2 py-0.5 text-[11px] font-extrabold">
                    {count}
                  </span>
                ) : null}
              </Link>

              <span
                className="flex size-10 items-center justify-center rounded-pill bg-warm-2 text-[12px] font-extrabold text-ink-2"
                title={sessao?.nomeusu ?? undefined}
              >
                {iniciais ? iniciais : <User size={18} />}
              </span>
            </>
          ) : (
            <Link
              href="/entrar"
              className="flex h-10 items-center rounded-pill bg-accent px-5 text-[13.5px] font-bold text-white shadow-accent-sm transition hover:bg-accent-hover"
            >
              Entrar
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

function iniciaisDe(nome: string | null | undefined): string {
  if (!nome?.trim()) return '';
  const parts = nome.trim().split(/\s+/);
  const a = parts[0]?.[0] ?? '';
  const b = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (a + b).toUpperCase();
}
