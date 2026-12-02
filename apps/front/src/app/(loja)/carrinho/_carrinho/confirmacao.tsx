'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { CheckCircle } from '@phosphor-icons/react';
import { QRCodeSVG } from 'qrcode.react';
import { apiClient } from '@/lib/api/client';
import type { CobrancaPix, Pedido } from '@/lib/api/types';
import { Price } from '@/components/ui/Price';
import { ehPedidoTeste, ResultadoPedidoTeste } from './faixa-teste-mp';

export function ConfirmacaoPedido({
  pedido,
  pix,
  acoes,
  subtituloPagamento,
}: {
  pedido: Pedido;
  pix: CobrancaPix | null;
  /** Troca os botões do rodapé (o PDV do vendedor tem "Novo pedido"). */
  acoes?: ReactNode;
  /** Selo de confirmação quando pago online (ex.: Mercado Pago). */
  subtituloPagamento?: string | null;
}) {
  if (ehPedidoTeste(pedido)) {
    return <ResultadoPedidoTeste pedido={pedido} />;
  }

  return (
    <section className="mx-auto max-w-[560px] rounded-card border border-line bg-card px-6 py-10 text-center shadow-card">
      <CheckCircle size={48} weight="fill" className="mx-auto text-success" />
      <h1 className="mt-4 text-[24px] font-extrabold text-ink">Pedido enviado</h1>
      {subtituloPagamento ? (
        <p className="mt-2 inline-block rounded-pill bg-success/10 px-3 py-1 text-[12.5px] font-bold text-success">
          {subtituloPagamento}
        </p>
      ) : null}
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

      {pix ? <PagamentoPix nunota={pedido.nunota} inicial={pix} /> : null}

      {pedido.bloqueado ? (
        <p className="mt-4 text-[13px] font-semibold text-warn">
          O ERP reteve este pedido. Ele foi gravado, mas ainda não segue o
          fluxo normal.
        </p>
      ) : null}

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        {acoes ?? (
        <>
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
        </>
        )}
      </div>
    </section>
  );
}

/**
 * QR e copia-e-cola da cobrança gerada pelo ERP. Consulta a situação a cada
 * 5s até o banco baixar (ou o QR vencer), para o cliente ver que pagou.
 */
function PagamentoPix({ nunota, inicial }: { nunota: number; inicial: CobrancaPix }) {
  const [pix, setPix] = useState(inicial);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    if (pix.situacao !== 'aguardando') return;
    const id = setInterval(async () => {
      try {
        setPix(await apiClient<CobrancaPix>(`/orders/${nunota}/pix`));
      } catch {
        // Falha pontual de rede: a próxima volta tenta de novo.
      }
    }, 5000);
    return () => clearInterval(id);
  }, [nunota, pix.situacao]);

  async function copiar() {
    if (!pix.copia_e_cola) return;
    try {
      await navigator.clipboard.writeText(pix.copia_e_cola);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Sem permissão de área de transferência: o texto está na tela.
    }
  }

  if (pix.situacao === 'pago') {
    return (
      <p className="mt-6 rounded-control bg-success/10 px-4 py-3 text-[14px] font-bold text-success">
        Pix recebido. Obrigado!
      </p>
    );
  }

  if (pix.situacao === 'expirado') {
    return (
      <p className="mt-6 rounded-control bg-danger-soft px-4 py-3 text-[13.5px] font-semibold text-danger">
        O Pix deste pedido expirou. Fale com seu vendedor para gerar outro.
      </p>
    );
  }

  return (
    <div className="mt-6 rounded-card border border-line px-5 py-5">
      <h2 className="text-[15px] font-extrabold text-ink">Pague com Pix</h2>
      {pix.copia_e_cola ? (
        <QRCodeSVG value={pix.copia_e_cola} size={200} className="mx-auto mt-4" />
      ) : null}
      <p className="mt-4 break-all rounded-control bg-warm-2 px-3 py-2 text-left font-mono text-[11.5px] text-ink-2">
        {pix.copia_e_cola}
      </p>
      <button
        type="button"
        onClick={() => void copiar()}
        className="mt-3 inline-flex h-control items-center rounded-control bg-accent px-5 text-[14px] font-extrabold text-white shadow-accent-sm hover:bg-accent-hover"
      >
        {copiado ? 'Copiado!' : 'Copiar código Pix'}
      </button>
      {pix.expira_em ? (
        <p className="mt-3 text-[12.5px] text-muted">
          Válido até{' '}
          {new Date(pix.expira_em).toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit',
          })}
          . Esta tela atualiza sozinha quando o pagamento cair.
        </p>
      ) : null}
    </div>
  );
}
