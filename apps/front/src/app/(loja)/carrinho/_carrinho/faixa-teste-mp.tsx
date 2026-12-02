'use client';

import Link from 'next/link';
import { CheckCircle, Clock, Warning } from '@phosphor-icons/react';
import type { PagamentoMercadoPago, Pedido } from '@/lib/api/types';
import { Price } from '@/components/ui/Price';
import { ehStatusAprovado, rotuloStatusMercadoPago } from '@/lib/mercadopago/sdk';

export const TEXTO_FAIXA_PEDIDO_TESTE =
  'PEDIDO DE TESTE: o pagamento é simulado no ambiente de teste do Mercado Pago e este pedido NÃO é enviado ao ERP.';

/** Identifica pedido de teste pelo flag `teste` ou pelo `nunota` negativo sintético. */
export function ehPedidoTeste(
  pedido?: { nunota?: number | null; teste?: boolean } | null,
  pagamento?: { nunota?: number | null; teste?: boolean } | null,
): boolean {
  return Boolean(
    pedido?.teste === true ||
      pagamento?.teste === true ||
      (typeof pedido?.nunota === 'number' && pedido.nunota < 0) ||
      (typeof pagamento?.nunota === 'number' && pagamento.nunota < 0),
  );
}

/** Faixa destacada exibida apenas quando o pagamento online está em modo teste. */
export function FaixaPedidoTeste({ className = '' }: { className?: string }) {
  return (
    <div
      role="status"
      data-testid="faixa-pedido-teste"
      className={`flex items-start gap-2.5 rounded-control border-2 border-warn bg-warn-bg px-4 py-3 text-left text-[13px] font-bold text-ink ${className}`.trim()}
    >
      <Warning size={18} weight="fill" className="mt-0.5 shrink-0 text-warn" />
      <span>{TEXTO_FAIXA_PEDIDO_TESTE}</span>
    </div>
  );
}

/**
 * Tela simples de resultado para pedidos de teste (`nunota` negativo).
 * Nunca consulta `/orders/:nunota` nem gera link para detalhe no ERP.
 */
export function ResultadoPedidoTeste({
  pedido,
  pagamento,
}: {
  pedido: Pedido;
  pagamento?: PagamentoMercadoPago | null;
}) {
  const aprovado =
    pagamento == null ||
    ehStatusAprovado(pagamento.status) ||
    Boolean(pagamento.pedido_confirmado);
  const statusTexto = rotuloStatusMercadoPago(
    pagamento?.status ?? (aprovado ? 'approved' : 'pending'),
  );

  return (
    <section className="mx-auto max-w-[560px] rounded-card border border-line bg-card px-6 py-10 text-center shadow-card">
      <FaixaPedidoTeste className="mb-6" />

      {aprovado ? (
        <CheckCircle size={48} weight="fill" className="mx-auto text-success" />
      ) : (
        <Clock size={48} weight="bold" className="mx-auto text-warn" />
      )}

      <h1 className="mt-4 text-[24px] font-extrabold text-ink">
        {aprovado ? 'Pedido de teste aprovado' : 'Pedido de teste registrado'}
      </h1>

      <p
        className={
          aprovado
            ? 'mt-2 inline-block rounded-pill bg-success/10 px-3 py-1 text-[12.5px] font-bold text-success'
            : 'mt-2 inline-block rounded-pill bg-warn-bg px-3 py-1 text-[12.5px] font-bold text-warn'
        }
      >
        Status: {statusTexto}
      </p>

      <p className="mt-3 text-[14px] text-muted">
        {aprovado
          ? 'Pagamento simulado confirmado no ambiente de teste. Este pedido não foi enviado ao ERP.'
          : 'Este pedido de teste não foi enviado ao ERP.'}
      </p>

      <p className="mt-1 font-mono text-[12.5px] text-muted">
        Referência de teste: {pedido.nunota}
      </p>

      <div className="mt-5">
        <Price value={pedido.valor} className="text-[28px]" />
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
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
