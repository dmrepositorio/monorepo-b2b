import { cn } from '@/lib/cn';

export type EtapaCheckout = 'itens' | 'transporte' | 'pagamento';

const ETAPAS: { id: EtapaCheckout; n: number; label: string }[] = [
  { id: 'itens', n: 1, label: 'Itens' },
  { id: 'transporte', n: 2, label: 'Transporte' },
  { id: 'pagamento', n: 3, label: 'Pagamento' },
];

export function StepperCheckout({
  etapa,
  onIr,
}: {
  etapa: EtapaCheckout;
  onIr: (etapa: EtapaCheckout) => void;
}) {
  const atual = ETAPAS.findIndex((e) => e.id === etapa);

  return (
    <ol className="flex flex-wrap items-center gap-2">
      {ETAPAS.map((e, i) => {
        const ativa = e.id === etapa;
        const feita = i < atual;
        return (
          <li key={e.id} className="flex items-center gap-2">
            {i > 0 ? (
              <span
                aria-hidden
                className={cn(
                  'hidden h-px w-8 sm:block',
                  feita ? 'bg-accent' : 'bg-line-strong',
                )}
              />
            ) : null}
            <button
              type="button"
              onClick={() => onIr(e.id)}
              className={cn(
                'inline-flex h-[38px] items-center gap-2 rounded-pill px-4 text-[12px] font-extrabold uppercase tracking-[0.06em] transition',
                ativa && 'bg-accent text-white',
                feita && !ativa && 'bg-accent-soft text-accent-ink',
                !ativa && !feita && 'bg-warm-2 text-muted',
              )}
            >
              <span className="tabular-nums">{e.n}</span>
              {e.label}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
