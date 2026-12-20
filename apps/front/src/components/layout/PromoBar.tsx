'use client';

import Link from 'next/link';
import { useSession } from '@/features/auth/session-provider';

/** `aviso` vem da marca (painel); vazio = só os links. */
export function PromoBar({ aviso }: { aviso: string }) {
  const { logado, sessao } = useSession();
  const nome = sessao?.customer?.nomeparc || sessao?.nomeusu;

  return (
    <div className="bg-[#141a26] text-[11px] text-white/70 sm:text-[12px]">
      <div className="mx-auto flex max-w-container items-center justify-between gap-3 px-4 py-2 loja:px-6">
        <p className="min-w-0 truncate">{aviso}</p>
        <div className="flex shrink-0 gap-3 text-white/85 sm:gap-4">
          {logado ? (
            <span className="max-w-[200px] truncate text-white">{nome ?? 'Conta'}</span>
          ) : (
            <Link href="/entrar" className="hover:text-white">
              Entrar
            </Link>
          )}
          <Link href="/" className="hidden hover:text-white sm:inline">
            Ajuda
          </Link>
          <Link
            href={logado ? '/pedidos' : '/entrar?next=%2Fpedidos'}
            className="hidden hover:text-white sm:inline"
          >
            Meus pedidos
          </Link>
        </div>
      </div>
    </div>
  );
}
