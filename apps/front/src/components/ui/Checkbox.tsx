'use client';

import { Check } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';

export type CheckboxProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
};

export function Checkbox({
  checked,
  onChange,
  label,
  disabled,
  className,
}: CheckboxProps) {
  return (
    <label
      className={cn(
        'inline-flex cursor-pointer items-center gap-2 text-[13.5px] text-ink-2',
        disabled && 'cursor-not-allowed opacity-50',
        className,
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border transition',
          checked
            ? 'border-accent bg-accent text-white'
            : 'border-line-strong bg-white',
        )}
      >
        {checked ? <Check size={12} weight="bold" /> : null}
      </button>
      {label}
    </label>
  );
}
