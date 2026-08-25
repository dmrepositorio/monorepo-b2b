import type { EstoqueLocal } from '@/lib/api/types';

export function Estoque({ locais }: { locais: EstoqueLocal[] }) {
  if (locais.length === 0) return null;

  const max = Math.max(...locais.map((l) => l.disponivel), 0);

  return (
    <section className="mt-10">
      <h2 className="mb-4 text-[18px] font-extrabold tracking-tight text-ink">
        Estoque do produto
      </h2>
      <ul className="space-y-3 rounded-card border border-line bg-card p-5">
        {locais.map((l) => {
          const pct = max > 0 ? Math.round((l.disponivel / max) * 100) : 0;
          const nome =
            [l.empresa, l.local].filter(Boolean).join(' · ') ||
            `Filial ${l.codemp}`;
          return (
            <li key={`${l.codemp}-${l.codlocal}`}>
              <div className="mb-1.5 flex items-baseline justify-between gap-3">
                <span className="text-[13px] font-semibold text-ink-2">{nome}</span>
                <span className="font-mono text-[12.5px] font-bold tabular-nums text-success">
                  {l.disponivel.toLocaleString('pt-BR')}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-pill bg-warm-2">
                <div
                  className="h-full rounded-pill bg-success"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
