'use client';

import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@/lib/cn';
import { useMarca } from '@/features/marca/marca-provider';
import { FormEntrar } from './form-entrar';
import { FormCriar } from './form-criar';

export function CardAuth({ abaInicial }: { abaInicial: 'entrar' | 'criar' }) {
  const [aba, setAba] = useState<'entrar' | 'criar'>(abaInicial);
  // Sem o acesso do cliente na licença, a loja é só o portal do vendedor.
  const soVendedor = useMarca().recursos.acesso_cliente === false;
  const router = useRouter();
  const pathname = usePathname();

  function ir(proxima: 'entrar' | 'criar') {
    setAba(proxima);
    const qs = proxima === 'criar' ? '?aba=criar' : '';
    router.replace(`${pathname}${qs}`, { scroll: false });
  }

  if (soVendedor) {
    return (
      <div className="rounded-card-lg bg-card p-6 text-ink shadow-float loja:p-8">
        <h2 className="mb-6 text-[18px] font-extrabold">Entrada do vendedor</h2>
        <FormEntrar />
      </div>
    );
  }

  return (
    <div className="rounded-card-lg bg-card p-6 text-ink shadow-float loja:p-8">
      <div className="mb-6 flex rounded-pill bg-warm-2 p-1">
        <Aba ativa={aba === 'entrar'} onClick={() => ir('entrar')}>
          Entrar
        </Aba>
        <Aba ativa={aba === 'criar'} onClick={() => ir('criar')}>
          Criar conta
        </Aba>
      </div>
      {aba === 'entrar' ? <FormEntrar /> : <FormCriar irParaLogin={() => ir('entrar')} />}
    </div>
  );
}

function Aba({
  ativa,
  onClick,
  children,
}: {
  ativa: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'h-10 flex-1 rounded-pill text-[12px] font-extrabold uppercase tracking-[0.06em] transition',
        ativa ? 'bg-white text-ink shadow-float' : 'text-ink-2 hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}
