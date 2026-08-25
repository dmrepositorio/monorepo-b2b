import type { InputHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type CampoProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  icon?: ReactNode;
  right?: ReactNode;
  error?: string;
  /** Aviso neutro abaixo do campo. O `error` tem prioridade sobre ele. */
  hint?: string;
  /** Aplica `font-mono` no input (CNPJ, CEP, código). */
  mono?: boolean;
  inputClassName?: string;
};

/** Input 48px do card de login. Ícone à esquerda, erro 412 embaixo. */
// TODO(fundação): candidato a componente compartilhado de formulário.
export function Campo({
  label,
  icon,
  right,
  error,
  hint,
  id,
  className,
  mono,
  inputClassName,
  ...input
}: CampoProps) {
  const inputId = id ?? input.name ?? label;

  return (
    <label className={cn('block', className)}>
      <span className="mb-1.5 block text-[12px] font-semibold text-muted">
        {label}
      </span>
      <span className="relative flex">
        {icon ? (
          <span className="pointer-events-none absolute inset-y-0 left-0 flex w-11 items-center justify-center text-muted-2">
            {icon}
          </span>
        ) : null}
        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          className={cn(
            'h-control-lg w-full rounded-control-lg border bg-white text-[14px] text-ink outline-none transition',
            'placeholder:text-muted-2 focus:border-accent',
            error ? 'border-danger' : 'border-line-strong',
            icon ? 'pl-11' : 'pl-3.5',
            right ? 'pr-11' : 'pr-3.5',
            input.readOnly && 'bg-warm-5 text-ink-2',
            mono && 'font-mono',
            inputClassName,
          )}
          {...input}
        />
        {right ? (
          <span className="absolute inset-y-0 right-0 flex items-center pr-2">
            {right}
          </span>
        ) : null}
      </span>
      {error ? (
        <span className="mt-1 block text-[12px] font-medium text-danger">
          {error}
        </span>
      ) : hint ? (
        <span className="mt-1 block text-[12px] text-muted">{hint}</span>
      ) : null}
    </label>
  );
}
