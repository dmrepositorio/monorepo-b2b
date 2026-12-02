'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowClockwise } from '@phosphor-icons/react';
import { botaoPrimario } from '../../_vendedor/ui';

export function BotaoTentarNovamente() {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();

  return (
    <button
      type="button"
      disabled={pendente}
      onClick={() => iniciar(() => router.refresh())}
      className={botaoPrimario}
    >
      <ArrowClockwise
        size={16}
        className={pendente ? 'animate-spin' : undefined}
        aria-hidden
      />
      {pendente ? 'Carregando…' : 'Tentar novamente'}
    </button>
  );
}
