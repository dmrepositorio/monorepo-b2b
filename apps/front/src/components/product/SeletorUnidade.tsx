'use client';

import { cn } from '@/lib/cn';
import type { UnidadeVenda } from '@/lib/api/types';
import { rotuloUnidade } from '@/lib/api/unidades';

/**
 * Escolha da unidade de venda (ex.: PC | CX c/ 10 PC). Só aparece quando o
 * produto tem alternativa — com uma unidade só, nada a escolher.
 */
export function SeletorUnidade({
  unidades,
  valor,
  onChange,
  className,
}: {
  unidades: UnidadeVenda[] | null | undefined;
  /** codvol escolhido; nulo = padrão. */
  valor: string | null | undefined;
  onChange: (codvol: string) => void;
  className?: string;
}) {
  if (!unidades || unidades.length <= 1) return null;
  const atual = unidades.find((u) => u.codvol === valor) ?? unidades.find((u) => u.padrao);

  return (
    <span
      role="radiogroup"
      aria-label="Unidade de venda"
      className={cn('inline-flex flex-wrap gap-1 rounded-control border border-line bg-warm-1 p-0.5', className)}
    >
      {unidades.map((u) => {
        const ativo = u.codvol === atual?.codvol;
        return (
          <button
            key={u.codvol}
            type="button"
            role="radio"
            aria-checked={ativo}
            title={u.descricao ?? undefined}
            onClick={() => onChange(u.codvol)}
            className={cn(
              'rounded-[8px] px-2.5 py-1 text-[12px] font-extrabold transition',
              ativo ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink',
            )}
          >
            {rotuloUnidade(u, unidades)}
          </button>
        );
      })}
    </span>
  );
}
