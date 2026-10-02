'use client';

import { Minus, Plus } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';
import {
  minimo,
  proximoValidoAbaixo,
  proximoValidoAcima,
} from '@/lib/api/qty';

export type QtyStepperSize = 'card' | 'row' | 'pdp';

export type QtyStepperProps = {
  value: number;
  onChange: (qty: number) => void;
  agrupamentoMinimo?: number | null;
  size?: QtyStepperSize;
  disabled?: boolean;
  /** 0 = fora do carrinho. Menos no mínimo zera. */
  allowZero?: boolean;
  className?: string;
};

const SIZE: Record<
  QtyStepperSize,
  { btn: string; value: string; wrap: string }
> = {
  card: {
    wrap: 'h-[38px]',
    btn: 'h-[38px] w-[28px]',
    value: 'min-w-[28px] text-[13px]',
  },
  row: {
    wrap: 'h-[34px]',
    btn: 'h-[34px] w-[30px]',
    value: 'min-w-[28px] text-[12.5px]',
  },
  pdp: {
    wrap: 'h-[46px]',
    btn: 'h-[46px] w-[34px]',
    value: 'min-w-[36px] text-[15px]',
  },
};

export function QtyStepper({
  value,
  onChange,
  agrupamentoMinimo = null,
  size = 'card',
  disabled,
  allowZero = false,
  className,
}: QtyStepperProps) {
  const s = SIZE[size];
  const min = minimo(agrupamentoMinimo);
  const podeMenos = !disabled && (allowZero ? value > 0 : value > min);

  return (
    <div
      className={cn(
        'inline-flex items-stretch overflow-hidden rounded-[10px] border border-line-strong bg-white',
        s.wrap,
        className,
      )}
    >
      <button
        type="button"
        aria-label="Diminuir quantidade"
        disabled={!podeMenos}
        onClick={() =>
          onChange(proximoValidoAbaixo(value, agrupamentoMinimo, allowZero))
        }
        className={cn(
          'flex items-center justify-center bg-warm-1 text-ink-2 transition hover:bg-warm-3 disabled:cursor-not-allowed disabled:text-disabled',
          s.btn,
        )}
      >
        <Minus size={12} weight="bold" />
      </button>
      <span
        className={cn(
          'flex items-center justify-center px-1 font-bold tabular-nums text-ink',
          s.value,
        )}
      >
        {value}
      </span>
      <button
        type="button"
        aria-label="Aumentar quantidade"
        disabled={disabled}
        onClick={() => onChange(proximoValidoAcima(value, agrupamentoMinimo))}
        className={cn(
          'flex items-center justify-center bg-warm-1 text-ink-2 transition hover:bg-warm-3 disabled:cursor-not-allowed disabled:text-disabled',
          s.btn,
        )}
      >
        <Plus size={12} weight="bold" />
      </button>
    </div>
  );
}
