'use client';

import { useRouter } from 'next/navigation';
import { logout } from '@/features/auth/actions';
import { useCart } from '@/features/cart/cart-provider';
import { botaoSecundario } from '../_vendedor/ui';

export function BotaoSair() {
  const router = useRouter();
  const { clear } = useCart();
  return (
    <button
      type="button"
      className={botaoSecundario}
      onClick={async () => {
        clear();
        await logout();
        router.push('/');
        router.refresh();
      }}
    >
      Sair
    </button>
  );
}
