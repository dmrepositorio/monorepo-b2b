'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { List, ShoppingCartSimple, User, X } from '@phosphor-icons/react';
import { logout } from '@/features/auth/actions';
import { useSession } from '@/features/auth/session-provider';
import { useCart } from '@/features/cart/cart-provider';
import { ehVendedor } from '@/features/auth/vendedor';
import { useMarca } from '@/features/marca/marca-provider';
import { LogoMarca } from '@/components/layout/LogoMarca';

const NAV = [
  { href: '/busca', label: 'Catálogo', privado: false },
  { href: '/campanhas', label: 'Ofertas', privado: false },
  { href: '/pedidos', label: 'Pedidos', privado: true },
  { href: '/financeiro', label: 'Financeiro', privado: true },
  { href: '/garantia', label: 'Trocas', privado: false },
] as const;

/** Vendedor logado: o menu do app (sem check-in), mais o catálogo. */
const NAV_VENDEDOR = [
  { href: '/vendedor', label: 'Início', privado: true },
  { href: '/vendedor/pdv', label: 'Novo pedido', privado: true },
  { href: '/vendedor/clientes', label: 'Clientes', privado: true },
  { href: '/busca', label: 'Catálogo', privado: false },
  { href: '/campanhas', label: 'Ofertas', privado: false },
  { href: '/vendedor/pedidos', label: 'Pedidos', privado: true },
] as const;

const CONTA_EMPRESA = [
  { href: '/pedidos', label: 'Pedidos' },
  { href: '/financeiro', label: 'Financeiro' },
  { href: '/carrinho', label: 'Carrinho' },
  { href: '/campanhas', label: 'Ofertas' },
  { href: '/garantia', label: 'Trocas' },
];

const CONTA_VENDEDOR = [
  { href: '/vendedor', label: 'Área do vendedor' },
  { href: '/vendedor/pdv', label: 'Novo pedido' },
  { href: '/vendedor/clientes', label: 'Clientes' },
  { href: '/vendedor/pedidos', label: 'Pedidos' },
  { href: '/campanhas', label: 'Ofertas' },
  { href: '/carrinho', label: 'Carrinho' },
  { href: '/vendedor/perfil', label: 'Meu perfil' },
];

function paraLogin(destino: string) {
  return `/entrar?next=${encodeURIComponent(destino)}`;
}

export function Header() {
  const { logado, sessao } = useSession();
  const marca = useMarca();
  const { count, hydrated, clear } = useCart();
  const pathname = usePathname();
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [menuConta, setMenuConta] = useState(false);
  const contaRef = useRef<HTMLDivElement>(null);
  const vendedor = ehVendedor(sessao);
  const nav = vendedor ? NAV_VENDEDOR : NAV;
  // Vendedor: o customer é o cliente em atendimento, não quem está logado.
  const nome = vendedor
    ? sessao?.nomeusucplt || sessao?.nomeusu
    : sessao?.customer?.nomeparc || sessao?.nomeusu;

  useEffect(() => {
    setAberto(false);
    setMenuConta(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuConta) return;
    function fora(e: MouseEvent) {
      if (!contaRef.current?.contains(e.target as Node)) setMenuConta(false);
    }
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [menuConta]);

  async function sair() {
    setMenuConta(false);
    // O carrinho fica no localStorage: sem limpar, a próxima conta herda ele.
    clear();
    await logout();
    router.push('/');
    router.refresh();
  }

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
          <LogoMarca
            logoUrl={marca.logoUrl}
            nome={marca.nome}
            propria={marca.propria}
            className="h-9 w-auto max-w-[120px] object-contain sm:h-10 sm:max-w-[140px] loja:h-[52px] loja:max-w-[168px]"
          />
        </Link>

        <nav
          id="nav-loja"
          className="hidden flex-1 items-center justify-center gap-1 loja:flex"
        >
          {nav.map((item) => (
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
            // Vendedor monta o pedido no PDV, não no carrinho da loja.
            href={vendedor ? '/vendedor/pdv' : logado ? '/carrinho' : paraLogin('/carrinho')}
            className="relative flex h-10 items-center justify-center rounded-[12px] bg-accent px-3 text-[13px] font-bold text-white shadow-accent-sm transition hover:brightness-[.94] loja:gap-2 loja:px-4"
          >
            <ShoppingCartSimple size={18} />
            <span className="hidden loja:inline">{vendedor ? 'Pedido' : 'Carrinho'}</span>
            {logado && hydrated && count > 0 ? (
              <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-pill bg-ink px-1 text-[11px] loja:static loja:ml-1 loja:bg-white/[.24]">
                {count}
              </span>
            ) : null}
          </Link>

          {logado ? (
            <div ref={contaRef} className="relative">
              <button
                type="button"
                title={nome ?? 'Minha conta'}
                aria-label="Minha conta"
                aria-expanded={menuConta}
                aria-haspopup="menu"
                onClick={() => setMenuConta((v) => !v)}
                className="flex h-10 w-10 items-center justify-center rounded-pill border border-line bg-warm-2 text-ink-2"
              >
                <User size={18} />
              </button>
              {menuConta ? (
                <div
                  role="menu"
                  className="absolute right-0 top-[calc(100%+8px)] z-50 w-[240px] overflow-hidden rounded-card border border-line bg-card py-1 shadow-float"
                >
                  <p className="truncate px-3 py-2 text-[13px] font-extrabold text-ink">
                    {nome ?? 'Minha conta'}
                  </p>
                  {(vendedor ? CONTA_VENDEDOR : CONTA_EMPRESA).map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      role="menuitem"
                      className="block px-3 py-2 text-[14px] font-semibold text-ink-2 hover:bg-warm-2 hover:text-ink"
                      onClick={() => setMenuConta(false)}
                    >
                      {item.label}
                    </Link>
                  ))}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={sair}
                    className="block w-full px-3 py-2 text-left text-[14px] font-semibold text-ink-2 hover:bg-warm-2 hover:text-ink"
                  >
                    Sair
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <Link
              href={paraLogin('/')}
              title="Entrar"
              aria-label="Entrar"
              className="flex h-10 w-10 items-center justify-center rounded-pill border border-line bg-warm-2 text-ink-2"
            >
              <User size={18} />
            </Link>
          )}
        </div>
      </div>

      {aberto ? (
        <nav className="absolute inset-x-0 top-full z-50 border-b border-t border-line bg-card px-4 py-2 shadow-card loja:hidden">
          {nav.map((item) => (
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
