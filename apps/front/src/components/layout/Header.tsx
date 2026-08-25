'use client';

import Link from 'next/link';
import {
  Bell,
  CaretDown,
  Eye,
  EyeSlash,
  FlagCheckered,
  ShoppingCartSimple,
  User,
} from '@phosphor-icons/react';
import { useSession } from '@/features/auth/session-provider';
import { useCart } from '@/features/cart/cart-provider';
import { useMarca } from '@/features/marca/marca-provider';

/**
 * Header de 72px — os valores vêm do arquivo do design
 * (`.design/telas/Social Distribuidora Home.dc.html`), não de aproximação.
 *
 * O bloco da direita é o mesmo nos dois estados, como no arquivo. Deslogado,
 * carrinho e conta levam para o login em vez de sumirem — o desenho continua
 * igual e o visitante entende para onde ir.
 *
 * Uma única diferença em relação ao arquivo: o sino vai **sem o badge "6"**.
 * Não existe endpoint de notificações, e número fixo na tela é dado inventado.
 */

/**
 * `privado` marca o que só existe com sessão. Deslogado, o item leva ao login
 * levando `next` — clicar em "Pedidos" e cair numa página vazia é pior do que
 * ser mandado para entrar.
 */
const NAV = [
  { href: '/busca', label: 'Categorias', caret: true, privado: false },
  { href: '/pedidos', label: 'Pedidos', privado: true },
  { href: '/financeiro', label: 'Financeiro', privado: true },
  { href: '/garantia', label: 'Garantia', privado: false },
  { href: '/campanhas', label: 'Campanhas', privado: false },
] as const;

function paraLogin(destino: string) {
  return `/entrar?next=${encodeURIComponent(destino)}`;
}

const BOTAO_ICONE =
  'flex h-10 w-10 items-center justify-center rounded-[12px] border border-line bg-card text-ink-2 transition-colors hover:border-disabled';

export function Header() {
  const { logado, sessao, ocultarPrecos, toggleOcultarPrecos } = useSession();
  const { count, hydrated } = useCart();
  const { logoUrl } = useMarca();

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-card/[.94] backdrop-blur-[10px]">
      <div className="mx-auto flex max-w-container flex-col gap-4 px-6 py-4 loja:h-header loja:flex-row loja:items-center loja:gap-7 loja:py-0">
        <Link href="/" className="flex shrink-0 items-center gap-3 text-ink">
          {/* Logo enviado no painel manda; sem ele, a marca desenhada no design. */}
          {logoUrl ? (
            <img
              src={logoUrl}
              alt="Social Distribuidora"
              className="h-[42px] w-auto max-w-[190px] object-contain"
            />
          ) : (
            <>
              <span className="flex h-[42px] w-[42px] items-center justify-center rounded-[12px] bg-accent shadow-[0_6px_14px_rgba(235,90,14,.28)]">
                <FlagCheckered size={22} weight="fill" color="#FFFFFF" />
              </span>
              <span>
            <span className="block font-black italic leading-none tracking-[-.02em] text-[20px]">
              SOCIAL
            </span>
            <span className="mt-[3px] block text-[9.5px] font-bold tracking-[.15em] text-muted-3">
              DISTRIBUIDORA · PEÇAS &amp; ACESSÓRIOS
            </span>
              </span>
            </>
          )}
        </Link>

        <nav className="flex flex-wrap items-center gap-1 loja:flex-1 loja:flex-nowrap loja:justify-center">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={
                item.privado && !logado ? paraLogin(item.href) : item.href
              }
              className="flex items-center gap-1.5 rounded-pill px-[14px] py-[9px] text-[14px] font-semibold text-ink-2 transition-colors hover:bg-warm-2 hover:text-ink"
            >
              {item.label}
              {'caret' in item && item.caret ? (
                <CaretDown size={11} color="#948E82" />
              ) : null}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleOcultarPrecos}
            title="Mostrar ou ocultar preços"
            aria-label={ocultarPrecos ? 'Mostrar preços' : 'Ocultar preços'}
            className={BOTAO_ICONE}
          >
            {ocultarPrecos ? <EyeSlash size={19} /> : <Eye size={19} />}
          </button>

          <button
            type="button"
            title="Notificações"
            aria-label="Notificações"
            className={BOTAO_ICONE}
          >
            <Bell size={19} />
          </button>

          <Link
            href={logado ? '/carrinho' : paraLogin('/carrinho')}
            className="flex h-10 items-center gap-2 rounded-[12px] bg-accent px-4 text-[13.5px] font-bold text-white shadow-accent-sm transition hover:brightness-[.94]"
          >
            <ShoppingCartSimple size={18} />
            Carrinho
            {logado && hydrated && count > 0 ? (
              <span className="rounded-pill bg-white/[.24] px-2 py-px text-[12px]">
                {count}
              </span>
            ) : null}
          </Link>

          <Link
            href={logado ? '/pedidos' : paraLogin('/pedidos')}
            title={logado ? (sessao?.nomeusu ?? 'Minha conta') : 'Entrar'}
            aria-label={logado ? 'Minha conta' : 'Entrar'}
            className="flex h-10 w-10 items-center justify-center rounded-pill border border-line bg-warm-2 text-ink-2 transition-colors hover:border-disabled"
          >
            <User size={18} />
          </Link>
        </div>
      </div>
    </header>
  );
}
