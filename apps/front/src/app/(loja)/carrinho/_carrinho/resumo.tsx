import { FilePdf } from '@phosphor-icons/react';
import { Price } from '@/components/ui/Price';
import type { OpcaoEntrega } from '@/lib/api/types';
import { cn } from '@/lib/cn';
import { quemPaga } from './transporte';

export function ResumoPedido({
  subtotal,
  entrega,
  disabled,
  loading,
  label,
  onAvancar,
  onOrcamento,
  orcamentoDisabled,
  orcamentoLoading,
}: {
  subtotal: number;
  /** Nula = a do cadastro: o frete só sai no ERP. */
  entrega?: OpcaoEntrega | null;
  disabled?: boolean;
  loading?: boolean;
  label: string;
  onAvancar: () => void;
  onOrcamento?: () => void;
  orcamentoDisabled?: boolean;
  orcamentoLoading?: boolean;
}) {
  // Frete do cliente (FOB) soma no total; o CIF a Social paga e a retirada
  // não tem frete.
  const freteCobrado =
    entrega && entrega.cif_fob === 'F' ? entrega.vlrfrete : 0;

  return (
    <aside className="rounded-card border border-line bg-card p-5 shadow-card loja:sticky loja:top-[calc(theme(spacing.header)+16px)]">
      <h2 className="text-[15px] font-extrabold text-ink">Resumo do pedido</h2>

      <dl className="mt-4 space-y-3 text-[13.5px]">
        {/*
          Cashback, "Total sem desconto", "Desconto total" e a linha do Pix
          ficam de fora: a API não tem desconto e ninguém definiu a regra do
          Pix (o design chumbou subtotal × 0.957). Número inventado aqui vira
          preço na frente do cliente.
        */}
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-muted">Frete</dt>
          {/*
            Sem opção escolhida o frete sai da transportadora do cadastro, no
            ERP. Não chutar R$ 0 — pareceria grátis.
          */}
          <dd className="text-right font-semibold text-ink-2">
            {!entrega ? (
              'Calculado no envio'
            ) : entrega.cif_fob === 'A' ? (
              'A combinar'
            ) : entrega.cif_fob === 'D' ? (
              'Retirar no local'
            ) : entrega.vlrfrete > 0 ? (
              <Price value={entrega.vlrfrete} />
            ) : (
              'Sem frete'
            )}
          </dd>
        </div>
        {entrega ? (
          <p className="-mt-2 text-right text-[12px] text-muted">
            {quemPaga(entrega)}
          </p>
        ) : null}
        <div className="flex items-baseline justify-between gap-4 border-t border-line pt-3">
          <dt className="text-[15px] font-extrabold text-ink">Total</dt>
          <dd>
            <Price value={subtotal + freteCobrado} className="text-[22px]" />
          </dd>
        </div>
      </dl>

      <button
        type="button"
        disabled={disabled || loading || orcamentoLoading}
        onClick={onAvancar}
        className={cn(
          'mt-5 flex h-control-lg w-full items-center justify-center rounded-control-lg bg-accent text-[14px] font-extrabold text-white shadow-accent transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60',
        )}
      >
        {loading ? 'Enviando…' : label}
      </button>

      {onOrcamento ? (
        <button
          type="button"
          disabled={orcamentoDisabled || loading || orcamentoLoading}
          onClick={onOrcamento}
          className="mt-2.5 flex h-control w-full items-center justify-center gap-2 rounded-control-lg border border-accent bg-card text-[14px] font-extrabold text-accent transition hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-60"
        >
          <FilePdf size={18} weight="bold" />
          {orcamentoLoading ? 'Gerando orçamento…' : 'Orçamento'}
        </button>
      ) : null}
    </aside>
  );
}
