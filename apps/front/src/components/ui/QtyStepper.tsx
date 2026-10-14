'use client';

import { useEffect, useState } from 'react';
import { Minus, Plus } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';
import {
  minimo,
  normalizar,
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
  /** Deixa digitar a quantidade (vale no Enter ou ao sair) e usar ↑/↓. */
  editavel?: boolean;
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
  editavel = false,
  className,
}: QtyStepperProps) {
  const s = SIZE[size];
  const min = minimo(agrupamentoMinimo);
  const podeMenos = !disabled && (allowZero ? value > 0 : value > min);
  const [texto, setTexto] = useState(String(value));

  useEffect(() => setTexto(String(value)), [value]);

  /** Digitado fora do múltiplo sobe para o próximo válido, como no + e −. */
  function aplicar() {
    const qty = Number(texto);
    if (texto.trim() === '' || !Number.isFinite(qty) || qty < 0) {
      setTexto(String(value));
      return;
    }
    const nova =
      qty === 0 && allowZero
        ? 0
        : normalizar(Math.floor(qty), agrupamentoMinimo);
    setTexto(String(nova));
    if (nova !== value) onChange(nova);
  }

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
      {editavel ? (
        <input
          type="text"
          inputMode="numeric"
          aria-label="Quantidade"
          disabled={disabled}
          value={texto}
          onChange={(e) => setTexto(e.target.value.replace(/\D/g, ''))}
          onBlur={aplicar}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            // ↑ e ↓ andam um passo, como o + e o −.
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              onChange(proximoValidoAcima(value, agrupamentoMinimo));
            }
            if (e.key === 'ArrowDown' && podeMenos) {
              e.preventDefault();
              onChange(
                proximoValidoAbaixo(value, agrupamentoMinimo, allowZero),
              );
            }
          }}
          className={cn(
            'w-[44px] px-1 text-center font-bold tabular-nums text-ink outline-none focus:bg-warm-1',
            s.value,
          )}
        />
      ) : (
        <span
          className={cn(
            'flex items-center justify-center px-1 font-bold tabular-nums text-ink',
            s.value,
          )}
        >
          {value}
        </span>
      )}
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
