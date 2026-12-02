'use client';

import { useEffect, useState } from 'react';
import { ArrowSquareOut, Check, Copy } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import type {
  PagamentoMercadoPago,
  PagamentosPedidoMercadoPago,
} from '@/lib/api/types';
import {
  ehStatusPendente,
  formatarDataBr,
  formatarDataHoraBr,
  rotuloStatusMercadoPago,
  urlExternaSegura,
} from '@/lib/mercadopago/sdk';

const ROTULO_MEIO: Record<PagamentoMercadoPago['metodo'], string> = {
  cartao: 'Cartão de crédito',
  pix: 'Pix',
  boleto: 'Boleto bancário',
};

/**
 * Mostra a situação do pagamento online (Mercado Pago) em pedidos rascunho
 * da empresa — por exemplo, boleto aguardando pagamento com link e linha
 * digitável. Se o rascunho não tiver pagamento online, não exibe nada.
 */
export function PagamentoOnlinePedido({ nunota }: { nunota: number }) {
  const [pagamento, setPagamento] = useState<PagamentoMercadoPago | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    let ativo = true;
    const controller = new AbortController();

    apiClient<PagamentosPedidoMercadoPago>(`/payments/mercadopago/orders/${nunota}`, {
      signal: controller.signal,
    })
      .then((dados) => {
        if (ativo) setPagamento(dados.ultimo_pagamento ?? null);
      })
      .catch(() => {
        // Rascunho sem pagamento online ou erro pontual: mantém o detalhe normal.
      });

    return () => {
      ativo = false;
      controller.abort();
    };
  }, [nunota]);

  if (!pagamento) return null;

  const pendente = ehStatusPendente(pagamento.status);
  const linkBoleto = urlExternaSegura(pagamento.boleto?.url);
  const vencimento = formatarDataBr(
    pagamento.metodo === 'boleto'
      ? (pagamento.boleto?.expira_em ?? pagamento.expira_em)
      : null,
  );
  const expiraPix = formatarDataHoraBr(
    pagamento.metodo === 'pix'
      ? (pagamento.pix?.expira_em ?? pagamento.expira_em)
      : null,
  );
  const codigoCopiavel =
    pagamento.metodo === 'boleto'
      ? pagamento.boleto?.linha_digitavel
      : pagamento.metodo === 'pix'
        ? pagamento.pix?.qr_code
        : null;

  async function copiar() {
    if (!codigoCopiavel) return;
    try {
      await navigator.clipboard.writeText(codigoCopiavel);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      // Sem permissão de área de transferência.
    }
  }

  return (
    <section className="rounded-card border border-warn-line bg-warn-bg p-5 shadow-card">
      <h2 className="mb-1 text-[15px] font-extrabold text-ink">
        Pagamento online ({ROTULO_MEIO[pagamento.metodo]})
      </h2>
      <p className="text-[13px] font-bold text-warn">
        {rotuloStatusMercadoPago(pagamento.status)}
      </p>

      {pendente ? (
        <p className="mt-2 text-[12.5px] text-ink-2">
          O pedido fica aguardando pagamento e só é confirmado depois que o pagamento for
          aprovado.
        </p>
      ) : null}

      {vencimento ? (
        <p className="mt-2 text-[12.5px] text-ink-2">
          Vencimento: <strong className="text-ink">{vencimento}</strong>
        </p>
      ) : null}

      {expiraPix ? (
        <p className="mt-2 text-[12.5px] text-ink-2">
          Válido até: <strong className="text-ink">{expiraPix}</strong>
        </p>
      ) : null}

      {codigoCopiavel && pendente ? (
        <div className="mt-3">
          <p className="break-all rounded-control border border-line bg-white px-2.5 py-2 font-mono text-[11px] text-ink">
            {codigoCopiavel}
          </p>
          <button
            type="button"
            onClick={() => void copiar()}
            className="mt-2 inline-flex h-control-sm items-center gap-1.5 rounded-control border border-line bg-white px-3 text-[12.5px] font-bold text-ink-2 hover:bg-warm-2"
          >
            {copiado ? <Check size={14} weight="bold" /> : <Copy size={14} weight="bold" />}
            {copiado ? 'Copiado!' : 'Copiar'}
          </button>
        </div>
      ) : null}

      {linkBoleto && pendente ? (
        <a
          href={linkBoleto}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex h-control-sm w-full items-center justify-center gap-1.5 rounded-control bg-accent px-4 text-[13px] font-extrabold text-white shadow-accent-sm hover:bg-accent-hover"
        >
          <ArrowSquareOut size={16} weight="bold" />
          Abrir boleto
        </a>
      ) : null}
    </section>
  );
}
