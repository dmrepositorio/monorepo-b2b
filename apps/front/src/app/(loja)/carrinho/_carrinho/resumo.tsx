import { Price } from '@/components/ui/Price';
import { cn } from '@/lib/cn';

export function ResumoPedido({
  subtotal,
  disabled,
  loading,
  label,
  onAvancar,
}: {
  subtotal: number;
  disabled?: boolean;
  loading?: boolean;
  label: string;
  onAvancar: () => void;
}) {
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
            Não existe calculadora de frete. vlrfrete é opcional no POST e o
            ERP quase nunca recebe valor. Não chutar R$ 0 — pareceria grátis.
          */}
          <dd className="font-semibold text-ink-2">A combinar</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 border-t border-line pt-3">
          <dt className="text-[15px] font-extrabold text-ink">Total</dt>
          <dd>
            <Price value={subtotal} className="text-[22px]" />
          </dd>
        </div>
      </dl>

      <button
        type="button"
        disabled={disabled || loading}
        onClick={onAvancar}
        className={cn(
          'mt-5 flex h-control-lg w-full items-center justify-center rounded-control-lg bg-accent text-[14px] font-extrabold text-white shadow-accent transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60',
        )}
      >
        {loading ? 'Enviando…' : label}
      </button>
    </aside>
  );
}
