'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowSquareOut, Barcode, Check, Copy } from '@phosphor-icons/react';
import type { PagamentoMercadoPago, Pedido } from '@/lib/api/types';
import { Price } from '@/components/ui/Price';
import { formatarDataBr, rotuloStatusMercadoPago, urlExternaSegura } from '@/lib/mercadopago/sdk';
import { ehPedidoTeste, FaixaPedidoTeste } from './faixa-teste-mp';

export function PagamentoBoletoMercadoPago({
  pedido,
  pagamento,
}: {
  pedido: Pedido;
  pagamento: PagamentoMercadoPago;
}) {
  const [copiado, setCopiado] = useState(false);

  const boleto = pagamento.boleto;
  const linkSeguro = urlExternaSegura(boleto?.url);
  const vencimento = formatarDataBr(boleto?.expira_em ?? pagamento.expira_em);
  const pedidoTeste = ehPedidoTeste(pedido, pagamento);

  async function copiarLinha() {
    if (!boleto?.linha_digitavel) return;
    try {
      await navigator.clipboard.writeText(boleto.linha_digitavel);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      // Sem permissão de área de transferência: a linha continua visível na tela.
    }
  }

  return (
    <section className="mx-auto max-w-[560px] rounded-card border border-line bg-card px-6 py-8 text-center shadow-card">
      {pedidoTeste ? <FaixaPedidoTeste className="mb-5" /> : null}

      <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent">
        <Barcode size={26} weight="bold" />
      </div>

      <h1 className="mt-4 text-[22px] font-extrabold text-ink">Boleto gerado</h1>
      <p className="mt-1 text-[13.5px] text-muted">
        {pedidoTeste
          ? `Pedido de teste (${pedido.nunota}) · ${rotuloStatusMercadoPago(pagamento.status)}`
          : `Pedido ${pedido.nunota} · aguardando pagamento`}
      </p>

      <div className="mt-4">
        <Price value={pedido.valor} className="text-[26px]" />
      </div>

      <p className="mt-5 rounded-control border border-warn-line bg-warn-bg px-4 py-3 text-left text-[13.5px] font-semibold text-ink-2">
        Seu pedido fica <strong>aguardando pagamento</strong> e só é confirmado depois que o boleto for pago.
      </p>

      <div className="mt-5 rounded-card border border-line bg-warm-4 px-5 py-5 text-left">
        {vencimento ? (
          <p className="text-[13.5px] text-ink-2">
            Vencimento: <strong className="text-ink">{vencimento}</strong>
          </p>
        ) : null}

        {boleto?.linha_digitavel ? (
          <div className="mt-3">
            <span className="block text-[12px] font-bold text-muted">Linha digitável</span>
            <p className="mt-1 break-all rounded-control border border-line bg-white px-3 py-2 font-mono text-[12px] text-ink">
              {boleto.linha_digitavel}
            </p>
            <button
              type="button"
              onClick={() => void copiarLinha()}
              className="mt-2.5 inline-flex h-control-sm items-center gap-1.5 rounded-control border border-line bg-white px-4 text-[13px] font-bold text-ink-2 hover:bg-warm-2"
            >
              {copiado ? <Check size={15} weight="bold" /> : <Copy size={15} weight="bold" />}
              {copiado ? 'Copiado!' : 'Copiar'}
            </button>
          </div>
        ) : null}

        {linkSeguro ? (
          <a
            href={linkSeguro}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex h-control w-full items-center justify-center gap-2 rounded-control bg-accent px-5 text-[14px] font-extrabold text-white shadow-accent-sm hover:bg-accent-hover"
          >
            <ArrowSquareOut size={18} weight="bold" />
            Abrir boleto
          </a>
        ) : null}
      </div>

      <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
        {!pedidoTeste ? (
          <Link
            href={`/pedidos/${pedido.nunota}`}
            className="inline-flex h-control items-center rounded-control border border-line px-5 text-[14px] font-bold text-ink-2 hover:bg-warm-2"
          >
            Ver pedido
          </Link>
        ) : null}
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
