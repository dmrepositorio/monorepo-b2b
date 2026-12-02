'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowClockwise, Check, Copy, QrCode } from '@phosphor-icons/react';
import { QRCodeSVG } from 'qrcode.react';
import { apiClient } from '@/lib/api/client';
import { ApiRequestError } from '@/lib/api/unwrap';
import type {
  PagamentoMercadoPago,
  PagamentosPedidoMercadoPago,
  Pedido,
} from '@/lib/api/types';
import { Price } from '@/components/ui/Price';
import {
  ehStatusAprovado,
  ehStatusCancelado,
  ehStatusExpirado,
  ehStatusRecusado,
  ehStatusTerminal,
  formatarDataHoraBr,
  rotuloStatusMercadoPago,
} from '@/lib/mercadopago/sdk';
import { ehPedidoTeste, FaixaPedidoTeste } from './faixa-teste-mp';

export const PIX_POLLING_INTERVALO_MS = 4000;
export const PIX_POLLING_MAX_TENTATIVAS = 150;

function montarDataUriQr(base64: string | null | undefined): string | null {
  const limpo = base64?.trim();
  if (!limpo) return null;
  if (limpo.startsWith('data:image/')) return limpo;
  return `data:image/png;base64,${limpo}`;
}

export function PagamentoPixMercadoPago({
  pedido,
  inicial,
  onAprovado,
  intervaloMs = PIX_POLLING_INTERVALO_MS,
  maxTentativas = PIX_POLLING_MAX_TENTATIVAS,
}: {
  pedido: Pedido;
  inicial: PagamentoMercadoPago;
  onAprovado: (pagamento: PagamentoMercadoPago) => void;
  /** Configurável em testes automatizados. */
  intervaloMs?: number;
  /** Limite máximo de consultas no polling. */
  maxTentativas?: number;
}) {
  const [pagamento, setPagamento] = useState<PagamentoMercadoPago>(inicial);
  const [copiado, setCopiado] = useState(false);
  const [gerandoNovo, setGerandoNovo] = useState(false);
  const [verificandoManual, setVerificandoManual] = useState(false);
  const [limiteAtingido, setLimiteAtingido] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [avisoRede, setAvisoRede] = useState<string | null>(null);
  const [ciclo, setCiclo] = useState(0);

  const onAprovadoRef = useRef(onAprovado);
  onAprovadoRef.current = onAprovado;

  const consultarStatus = useCallback(
    async (signal?: AbortSignal) => {
      const resposta = await apiClient<PagamentosPedidoMercadoPago>(
        `/payments/mercadopago/orders/${pedido.nunota}`,
        { signal },
      );
      setAvisoRede(null);
      const ultimo = resposta.ultimo_pagamento;
      const ehTesteResposta = Boolean(resposta.teste || pedido.teste || pedido.nunota < 0);
      if (ultimo) {
        const consolidado: PagamentoMercadoPago = {
          ...ultimo,
          pedido_confirmado: Boolean(resposta.pedido_confirmado || ultimo.pedido_confirmado),
          teste: Boolean(ultimo.teste || ehTesteResposta),
        };
        setPagamento(consolidado);
        if (ehStatusAprovado(consolidado.status) || consolidado.pedido_confirmado) {
          onAprovadoRef.current(consolidado);
        }
        return consolidado;
      }
      if (resposta.pedido_confirmado) {
        const confirmado: PagamentoMercadoPago = {
          ...inicial,
          status: 'approved',
          pedido_confirmado: true,
          teste: Boolean(inicial.teste || ehTesteResposta),
        };
        setPagamento(confirmado);
        onAprovadoRef.current(confirmado);
        return confirmado;
      }
      return null;
    },
    [pedido.nunota, pedido.teste, inicial],
  );

  // Polling em GET /api/payments/mercadopago/orders/:nunota com limite de
  // tentativas e parada limpa ao aprovar, expirar, recusar, cancelar ou desmontar.
  useEffect(() => {
    if (ehStatusTerminal(pagamento.status) || pagamento.pedido_confirmado) {
      return;
    }

    let ativo = true;
    let tentativas = 0;
    let falhasSeguidas = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let abortAtual: AbortController | null = null;

    setLimiteAtingido(false);

    const agendarProxima = () => {
      if (!ativo) return;
      if (tentativas >= maxTentativas) {
        setLimiteAtingido(true);
        return;
      }

      timer = setTimeout(async () => {
        if (!ativo) return;
        tentativas += 1;
        abortAtual = new AbortController();

        try {
          const resp = await consultarStatus(abortAtual.signal);
          if (!ativo) return;
          falhasSeguidas = 0;
          if (resp && (ehStatusTerminal(resp.status) || resp.pedido_confirmado)) {
            return;
          }
        } catch {
          if (!ativo) return;
          falhasSeguidas += 1;
          if (falhasSeguidas >= 3) {
            setAvisoRede(
              'Não foi possível verificar o pagamento automaticamente agora. Você pode conferir manualmente abaixo.',
            );
          }
        }

        if (ativo) {
          if (tentativas >= maxTentativas) {
            setLimiteAtingido(true);
          } else {
            agendarProxima();
          }
        }
      }, intervaloMs);
    };

    agendarProxima();

    return () => {
      ativo = false;
      if (timer) clearTimeout(timer);
      if (abortAtual) abortAtual.abort();
    };
  }, [pagamento.status, pagamento.pedido_confirmado, ciclo, intervaloMs, maxTentativas, consultarStatus]);

  const codigoPix = pagamento.pix?.qr_code ?? null;

  async function copiarCodigo() {
    if (!codigoPix) return;
    try {
      await navigator.clipboard.writeText(codigoPix);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      // Sem permissão de área de transferência: o código continua visível na tela.
    }
  }

  async function verificarAgora() {
    setVerificandoManual(true);
    setErroAcao(null);
    try {
      await consultarStatus();
    } catch (err) {
      setErroAcao(
        err instanceof ApiRequestError
          ? err.message
          : 'Não foi possível consultar o pagamento agora. Tente novamente.',
      );
    } finally {
      setVerificandoManual(false);
    }
  }

  async function gerarNovoPix() {
    setGerandoNovo(true);
    setErroAcao(null);
    setAvisoRede(null);
    try {
      const novo = await apiClient<PagamentoMercadoPago>('/payments/mercadopago', {
        method: 'POST',
        body: {
          nunota: pedido.nunota,
          metodo: 'pix',
        },
      });
      setPagamento(novo);
      setLimiteAtingido(false);
      setCiclo((c) => c + 1);
      if (ehStatusAprovado(novo.status) || novo.pedido_confirmado) {
        onAprovadoRef.current(novo);
      }
    } catch (err) {
      setErroAcao(
        err instanceof ApiRequestError
          ? err.message
          : 'Não foi possível gerar um novo Pix agora. Tente novamente.',
      );
    } finally {
      setGerandoNovo(false);
    }
  }

  const qrDataUri = montarDataUriQr(pagamento.pix?.qr_code_base64);
  const expiraFormatado = formatarDataHoraBr(pagamento.pix?.expira_em ?? pagamento.expira_em);
  const expirado = ehStatusExpirado(pagamento.status);
  const recusadoOuCancelado =
    ehStatusRecusado(pagamento.status) || ehStatusCancelado(pagamento.status);
  const pedidoTeste = ehPedidoTeste(pedido, pagamento);

  return (
    <section className="mx-auto max-w-[560px] rounded-card border border-line bg-card px-6 py-8 text-center shadow-card">
      {pedidoTeste ? <FaixaPedidoTeste className="mb-5" /> : null}

      <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent">
        <QrCode size={26} weight="bold" />
      </div>

      <h1 className="mt-4 text-[22px] font-extrabold text-ink">Pague com Pix</h1>
      <p className="mt-1 text-[13.5px] text-muted">
        {pedidoTeste
          ? `Pedido de teste (${pedido.nunota}) · ${rotuloStatusMercadoPago(pagamento.status)}`
          : `Pedido ${pedido.nunota} · aguardando pagamento`}
      </p>

      <div className="mt-4">
        <Price value={pedido.valor} className="text-[26px]" />
      </div>

      {expirado || recusadoOuCancelado ? (
        <div className="mt-6 rounded-control-lg border border-danger/20 bg-danger-soft px-4 py-5">
          <p className="text-[14px] font-bold text-danger">
            {expirado
              ? 'Este código Pix expirou.'
              : 'Este pagamento Pix não foi concluído.'}
          </p>
          <p className="mt-1 text-[13px] text-ink-2">
            Gere um novo código para pagar o mesmo pedido ({pedido.nunota}) sem precisar montar o carrinho de novo.
          </p>
          <button
            type="button"
            disabled={gerandoNovo}
            onClick={() => void gerarNovoPix()}
            className="mt-4 inline-flex h-control items-center justify-center gap-2 rounded-control bg-accent px-5 text-[14px] font-extrabold text-white shadow-accent-sm hover:bg-accent-hover disabled:opacity-60"
          >
            <ArrowClockwise size={16} weight="bold" />
            {gerandoNovo ? 'Gerando novo Pix…' : 'Gerar novo Pix'}
          </button>
        </div>
      ) : (
        <div className="mt-6 rounded-card border border-line bg-warm-4 px-5 py-5">
          {qrDataUri ? (
            <img
              src={qrDataUri}
              alt="QR Code Pix"
              className="mx-auto size-[210px] rounded-control bg-white p-2 shadow-sm"
            />
          ) : codigoPix ? (
            <QRCodeSVG
              value={codigoPix}
              size={200}
              className="mx-auto rounded-control bg-white p-2"
            />
          ) : null}

          {codigoPix ? (
            <>
              <p className="mt-4 break-all rounded-control border border-line bg-white px-3 py-2 text-left font-mono text-[11.5px] text-ink-2">
                {codigoPix}
              </p>
              <button
                type="button"
                onClick={() => void copiarCodigo()}
                className="mt-3 inline-flex h-control items-center gap-2 rounded-control bg-accent px-5 text-[14px] font-extrabold text-white shadow-accent-sm hover:bg-accent-hover"
              >
                {copiado ? <Check size={16} weight="bold" /> : <Copy size={16} weight="bold" />}
                {copiado ? 'Código copiado!' : 'Copiar código'}
              </button>
            </>
          ) : null}

          {expiraFormatado ? (
            <p className="mt-3 text-[12.5px] text-muted">
              Válido até <strong className="text-ink">{expiraFormatado}</strong>.
            </p>
          ) : null}

          {limiteAtingido ? (
            <div className="mt-4 rounded-control border border-warn-line bg-warn-bg px-3 py-2.5 text-[12.5px] text-ink-2">
              <p>A verificação automática foi pausada após várias tentativas.</p>
              <button
                type="button"
                disabled={verificandoManual}
                onClick={() => void verificarAgora()}
                className="mt-2 font-bold text-accent underline disabled:opacity-60"
              >
                {verificandoManual ? 'Verificando…' : 'Verificar status agora'}
              </button>
            </div>
          ) : (
            <p className="mt-2 text-[12.5px] text-muted">
              O pedido será confirmado automaticamente assim que o Pix for pago.
            </p>
          )}
        </div>
      )}

      {avisoRede ? (
        <div className="mt-4 rounded-control border border-warn-line bg-warn-bg px-4 py-3 text-[13px] text-ink-2">
          <p>{avisoRede}</p>
          <button
            type="button"
            disabled={verificandoManual}
            onClick={() => void verificarAgora()}
            className="mt-1 font-bold text-accent underline disabled:opacity-60"
          >
            {verificandoManual ? 'Verificando…' : 'Verificar agora'}
          </button>
        </div>
      ) : null}

      {erroAcao ? (
        <p className="mt-4 rounded-control bg-danger-soft px-4 py-3 text-[13px] font-semibold text-danger">
          {erroAcao}
        </p>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {pedidoTeste ? (
          <Link
            href="/busca"
            className="inline-flex h-control items-center rounded-control border border-line px-4 text-[13.5px] font-bold text-ink-2 hover:bg-warm-2"
          >
            Continuar comprando
          </Link>
        ) : (
          <Link
            href={`/pedidos/${pedido.nunota}`}
            className="inline-flex h-control items-center rounded-control border border-line px-4 text-[13.5px] font-bold text-ink-2 hover:bg-warm-2"
          >
            Ver pedido
          </Link>
        )}
      </div>
    </section>
  );
}
