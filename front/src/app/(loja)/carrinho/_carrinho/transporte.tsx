import { cn } from '@/lib/cn';

export type TipFrete = 'S' | 'N';

/**
 * Etapa 2 não existe no design — deriva do mesmo card.
 * `tipfrete` no ERP: 'S' = por conta do emitente (o padrão da base),
 * 'N' = por conta do destinatário.
 */
export function EtapaTransporte({
  valor,
  onChange,
}: {
  valor: TipFrete;
  onChange: (tipfrete: TipFrete) => void;
}) {
  return (
    <section className="rounded-card border border-line bg-card p-5 shadow-card">
      <h2 className="text-[15px] font-extrabold text-ink">Transporte</h2>
      <p className="mt-1 text-[13px] text-muted">
        Quem paga o frete. Não há calculadora de valor na API — o ERP
        registra só o tipo.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <Opcao
          selecionada={valor === 'S'}
          titulo="Por conta da Social"
          descricao="CIF — o emitente assume o frete (tipfrete S). É o padrão dos pedidos desta base."
          onClick={() => onChange('S')}
        />
        <Opcao
          selecionada={valor === 'N'}
          titulo="Por conta do destinatário"
          descricao="FOB — o cliente assume o frete (tipfrete N)."
          onClick={() => onChange('N')}
        />
      </div>
    </section>
  );
}

function Opcao({
  selecionada,
  titulo,
  descricao,
  onClick,
}: {
  selecionada: boolean;
  titulo: string;
  descricao: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-card border px-4 py-4 text-left transition',
        selecionada
          ? 'border-accent bg-accent-soft shadow-accent-sm'
          : 'border-line bg-warm-4 hover:border-line-strong',
      )}
    >
      <span className="block text-[14px] font-extrabold text-ink">{titulo}</span>
      <span className="mt-1 block text-[12.5px] leading-snug text-muted">
        {descricao}
      </span>
    </button>
  );
}
