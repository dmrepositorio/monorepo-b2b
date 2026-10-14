'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, ShoppingCartSimple } from '@phosphor-icons/react';
import { useSession } from '@/features/auth/session-provider';
import { useCart } from '@/features/cart/cart-provider';
import { formatBRL } from '@/lib/api/money';

/**
 * Barra fixa do pedido em montagem, como a do app: quantos itens, quanto dá
 * e o atalho para fechar. Some no próprio carrinho.
 */
export function BarraPedido() {
  const { logado, sessao } = useSession();
  const { count, subtotal, hydrated } = useCart();
  const pathname = usePathname();

  if (!logado || !hydrated || count === 0 || pathname.startsWith('/carrinho') || pathname.startsWith('/vendedor/pdv')) {
    return null;
  }

  const cliente = sessao?.perfil?.perfil_valor === 'V' ? sessao.customer?.nomeparc : null;

  return (
    <>
      {/* Reserva a altura da barra para ela não cobrir o fim da página. */}
      <div className="h-[76px]" />
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/[.97] backdrop-blur-[10px]">
        <div className="mx-auto flex max-w-container items-center gap-3 px-4 py-3 pr-24 loja:px-6 loja:pr-[300px]">
          <ShoppingCartSimple size={22} className="shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-extrabold text-ink">
              {count} {count === 1 ? 'item' : 'itens'} no pedido · {formatBRL(subtotal)}
            </p>
            {cliente ? (
              <p className="truncate text-[12px] text-muted">Cliente: {cliente}</p>
            ) : null}
          </div>
          <Link
            href={cliente !== null && sessao?.perfil?.perfil_valor === 'V' ? '/vendedor/pdv' : '/carrinho'}
            className="inline-flex h-control-sm shrink-0 items-center gap-2 rounded-control bg-accent px-4 text-[13px] font-extrabold text-white shadow-accent-sm hover:brightness-95"
          >
            Ir para o pedido <ArrowRight size={15} weight="bold" />
          </Link>
        </div>
      </div>
    </>
  );
}
