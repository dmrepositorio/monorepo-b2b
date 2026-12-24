import { WarningCircle } from '@phosphor-icons/react';
import { formatBRL } from '@/lib/api/money';
import type { SituacaoCliente as Situacao } from '@/lib/api/types';

/**
 * Situação, crédito e cidade do cliente escolhido. Bloqueado é só aviso: o
 * pedido segue para o ERP normalmente.
 */
export function SituacaoCliente({ situacao }: { situacao?: Situacao | null }) {
  if (!situacao) return null;

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
      {situacao.bloqueado ? (
        <span className="inline-flex items-center gap-1 rounded-control bg-danger-soft px-2 py-0.5 font-bold text-danger">
          <WarningCircle size={14} weight="fill" />
          {situacao.situacao ?? 'Sem situação'} · cliente bloqueado
        </span>
      ) : (
        <span>
          Situação: <strong className="text-ink">{situacao.situacao}</strong>
        </span>
      )}
      <span>
        Crédito: <strong className="text-ink">{situacao.credito == null ? 'não disponível' : formatBRL(situacao.credito)}</strong>
      </span>
      {situacao.cidade_uf ? <span>{situacao.cidade_uf}</span> : null}
    </div>
  );
}
