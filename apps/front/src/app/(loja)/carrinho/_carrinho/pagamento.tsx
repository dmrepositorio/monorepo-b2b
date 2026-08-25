import type { Negociacao } from '@/lib/api/types';
import { cn } from '@/lib/cn';

/**
 * Etapa 3 não existe no design. `codtipvenda` é obrigatório no POST /orders
 * — sem ele o ERP recusa o pedido. A lista vem de GET /negotiations.
 */
export function EtapaPagamento({
  negociacoes,
  valor,
  onChange,
  erro,
}: {
  negociacoes: Negociacao[];
  valor: number | null;
  onChange: (codtipvenda: number) => void;
  erro?: string | null;
}) {
  return (
    <section className="rounded-card border border-line bg-card p-5 shadow-card">
      <h2 className="text-[15px] font-extrabold text-ink">Pagamento</h2>
      <p className="mt-1 text-[13px] text-muted">
        Condição de pagamento (codtipvenda). Sem esta escolha o pedido
        não sobe.
      </p>

      {erro ? (
        <p className="mt-4 rounded-control bg-danger-soft px-3 py-2 text-[13px] font-semibold text-danger">
          {erro}
        </p>
      ) : null}

      {negociacoes.length === 0 && !erro ? (
        <p className="mt-4 text-[13px] text-muted">
          Nenhuma condição disponível para este vendedor. Tente atualizar.
        </p>
      ) : (
        <ul className="mt-4 grid gap-2">
          {negociacoes.map((n) => {
            const ativa = valor === n.codtipvenda;
            return (
              <li key={n.codtipvenda}>
                <button
                  type="button"
                  onClick={() => onChange(n.codtipvenda)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-control-lg border px-4 py-3 text-left transition',
                    ativa
                      ? 'border-accent bg-accent-soft'
                      : 'border-line bg-warm-4 hover:border-line-strong',
                  )}
                >
                  <span className="text-[14px] font-bold text-ink">
                    {n.descricao || `Negociação ${n.codtipvenda}`}
                  </span>
                  {n.do_vendedor ? (
                    <span className="shrink-0 rounded-pill bg-warm-3 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-muted">
                      Mais usada
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
