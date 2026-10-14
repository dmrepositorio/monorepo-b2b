import Link from 'next/link';
import { CaretRight } from '@phosphor-icons/react/dist/ssr';
import { formatBRL } from '@/lib/api/money';
import type { Pedido } from '@/lib/api/types';

/**
 * Tabela de pedidos, no mesmo desenho da tela de busca: cartão branco com
 * cabeçalho `warm-1`, linhas separadas por `line-soft` e hover `warm-4`.
 *
 * `dtneg` chega como `YYYY-MM-DD` da API. A formatação é manual em vez de
 * `new Date()` porque a string não tem fuso: interpretá-la como UTC joga o
 * pedido para o dia anterior em todo o Brasil.
 */

const COLUNAS =
  'grid grid-cols-[1.1fr_.8fr_.6fr_1fr_1fr_32px] items-center gap-3 px-4 py-3';

/** Cores por STATUSNOTA: A=Aberto, L=Liberado, P=Pendente. */
function estiloStatus(status: string | null): string {
  if (status === 'L') return 'bg-success/10 text-success';
  if (status === 'P') return 'bg-warn-bg text-warn';
  return 'bg-warm-2 text-ink-2';
}

function dataBr(iso: string | null): string {
  if (!iso) return '—';
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return dia && mes && ano ? `${dia}/${mes}/${ano}` : iso;
}

export function ListaPedidos({
  pedidos,
  mostrarCliente,
}: {
  pedidos: Pedido[];
  /** Vendedor vê pedidos de vários clientes: o nome entra na linha. */
  mostrarCliente?: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-card border border-line bg-card">
      <div
        className={`${COLUNAS} bg-warm-1 text-[11px] font-extrabold tracking-[.08em] text-muted`}
      >
        <span>PEDIDO</span>
        <span>DATA</span>
        <span className="text-center">ITENS</span>
        <span className="text-right">TOTAL</span>
        <span>SITUAÇÃO</span>
        <span />
      </div>

      {pedidos.map((p) => (
        <Link
          key={p.nunota}
          href={`/pedidos/${p.nunota}`}
          className={`${COLUNAS} border-t border-line-soft transition-colors hover:bg-warm-4`}
        >
          <span>
            <span className="block font-mono text-[13.5px] font-bold text-ink">
              {p.nunota}
            </span>
            {/* NUMNOTA só existe depois de faturar. */}
            <span className="mt-0.5 block text-[11px] text-muted">
              {p.numnota ? `NF ${p.numnota}` : 'sem nota fiscal'}
            </span>
            {mostrarCliente && p.nomeparc ? (
              <span className="mt-0.5 block truncate text-[12px] font-semibold text-ink-2">
                {p.nomeparc}
              </span>
            ) : null}
          </span>

          <span className="text-[13.5px] text-ink-2">{dataBr(p.dtneg)}</span>

          <span className="text-center text-[13.5px] font-bold text-ink-2">
            {p.qtd_itens ?? '—'}
          </span>

          <span className="text-right text-[14.5px] font-extrabold text-ink">
            {formatBRL(p.valor)}
          </span>

          <span className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded-pill px-2.5 py-1 text-[11px] font-extrabold ${estiloStatus(p.status)}`}
            >
              {p.status_desc ?? p.status ?? '—'}
            </span>
            {/* Rascunho ainda dá para editar; enviado, não. */}
            {p.rascunho ? (
              <span className="rounded-pill bg-accent-soft px-2.5 py-1 text-[11px] font-extrabold text-accent-ink">
                Rascunho
              </span>
            ) : null}
            {p.bloqueado ? (
              <span className="rounded-pill bg-danger-soft px-2.5 py-1 text-[11px] font-extrabold text-danger">
                Retido
              </span>
            ) : null}
          </span>

          <CaretRight size={16} className="justify-self-end text-disabled" />
        </Link>
      ))}
    </div>
  );
}
