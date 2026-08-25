'use client';

import Link from 'next/link';
import { CheckCircle } from '@phosphor-icons/react';
import type { Pedido } from '@/lib/api/types';
import { Price } from '@/components/ui/Price';

export function ConfirmacaoPedido({ pedido }: { pedido: Pedido }) {
  return (
    <section className="mx-auto max-w-[560px] rounded-card border border-line bg-card px-6 py-10 text-center shadow-card">
      <CheckCircle size={48} weight="fill" className="mx-auto text-success" />
      <h1 className="mt-4 text-[24px] font-extrabold text-ink">Pedido enviado</h1>
      <p className="mt-2 text-[14px] text-muted">
        Número interno {pedido.nunota}
        {pedido.numnota ? ` · nota ${pedido.numnota}` : null}
        {pedido.status_desc ? ` · ${pedido.status_desc}` : null}
      </p>

      <div className="mt-5">
        <Price value={pedido.valor} className="text-[28px]" />
      </div>

      {pedido.avisos && pedido.avisos.length > 0 ? (
        <ul className="mt-5 space-y-2 rounded-control border border-warn-line bg-warn-bg px-4 py-3 text-left text-[13px] text-ink-2">
          {pedido.avisos.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : null}

      {pedido.bloqueado ? (
        <p className="mt-4 text-[13px] font-semibold text-warn">
          O ERP reteve este pedido. Ele foi gravado, mas ainda não segue o
          fluxo normal.
        </p>
      ) : null}

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href={`/pedidos/${pedido.nunota}`}
          className="inline-flex h-control items-center rounded-control bg-accent px-5 text-[14px] font-extrabold text-white shadow-accent-sm hover:bg-accent-hover"
        >
          Ver pedido
        </Link>
        <Link
          href="/busca"
          className="inline-flex h-control items-center rounded-control border border-line px-5 text-[14px] font-bold text-ink-2 hover:bg-warm-2"
        >
          Continuar comprando
        </Link>
      </div>
    </section>
  );
}
