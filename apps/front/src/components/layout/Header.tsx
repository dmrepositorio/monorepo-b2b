'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { List, ShoppingCartSimple, User, X } from '@phosphor-icons/react';
import { useSession } from '@/features/auth/session-provider';
import { useCart } from '@/features/cart/cart-provider';

const LOGO_PADRAO = '/logo-social.png';

const NAV = [
  { href: '/busca', label: 'Catálogo', privado: false },
  { href: '/campanhas', label: 'Ofertas', privado: false },
  { href: '/pedidos', label: 'Pedidos', privado: true },
  { href: '/garantia', label: 'Trocas', privado: false },
] as const;

function paraLogin(destino: string) {
  return `/entrar?next=${encodeURIComponent(destino)}`;
}

export function Header() {
  const { logado, sessao } = useSession();
  const { count, hydrated } = useCart();
  const pathname = usePathname();
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    setAberto(false);
  }, [pathname]);

  return (
    <header className="relative sticky top-0 z-50 border-b border-line bg-card/[.94] backdrop-blur-[10px]">
      <div className="mx-auto flex h-16 max-w-container items-center gap-3 px-4 loja:h-header loja:gap-7 loja:px-6">
        <button
          type="button"
          className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-line text-ink loja:hidden"
          aria-expanded={aberto}
          aria-controls="nav-loja"
          aria-label={aberto ? 'Fechar menu' : 'Abrir menu'}
          onClick={() => setAberto((v) => !v)}
        >
          {aberto ? <X size={20} /> : <List size={20} />}
        </button>

        <Link href="/" className="min-w-0 shrink">
          <img
            src={LOGO_PADRAO}
            alt="Social Distribuidora"
            className="h-9 w-auto max-w-[120px] object-contain sm:h-10 sm:max-w-[140px] loja:h-[52px] loja:max-w-[168px]"
          />
        </Link>

        <nav
          id="nav-loja"
          className="hidden flex-1 items-center justify-center gap-1 loja:flex"
        >
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.privado && !logado ? paraLogin(item.href) : item.href}
              className="rounded-pill px-[14px] py-[9px] text-[14px] font-semibold text-ink-2 transition-colors hover:bg-warm-2 hover:text-ink"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <Link
            href={logado ? '/carrinho' : paraLogin('/carrinho')}
            className="relative flex h-10 items-center justify-center rounded-[12px] bg-accent px-3 text-[13px] font-bold text-white shadow-accent-sm transition hover:brightness-[.94] loja:gap-2 loja:px-4"
          >
            <ShoppingCartSimple size={18} />
            <span className="hidden loja:inline">Carrinho</span>
            {logado && hydrated && count > 0 ? (
              <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-pill bg-ink px-1 text-[11px] loja:static loja:ml-1 loja:bg-white/[.24]">
                {count}
              </span>
            ) : null}
          </Link>

          <Link
            href={logado ? '/pedidos' : paraLogin('/pedidos')}
            title={logado ? (sessao?.nomeusu ?? 'Minha conta') : 'Entrar'}
            aria-label={logado ? 'Minha conta' : 'Entrar'}
            className="flex h-10 w-10 items-center justify-center rounded-pill border border-line bg-warm-2 text-ink-2"
          >
            <User size={18} />
          </Link>
        </div>
      </div>

      {aberto ? (
        <nav className="absolute inset-x-0 top-full z-50 border-b border-t border-line bg-card px-4 py-2 shadow-card loja:hidden">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.privado && !logado ? paraLogin(item.href) : item.href}
              className="block rounded-[10px] px-3 py-3 text-[15px] font-semibold text-ink hover:bg-warm-2"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      ) : null}
    </header>
  );
}
