'use client';

import { cn } from '@/lib/cn';
import { formatBRL } from '@/lib/api/money';
import { useSession } from '@/features/auth/session-provider';

export type PriceProps = {
  value: number | null | undefined;
  /** Sufixo tipo `/un`. Só aparece quando o preço aparece. */
  suffix?: string;
  /** Preço de tabela na promoção: aparece riscado antes de `value`. */
  original?: number | null;
  className?: string;
};

/**
 * Preço. Deslogado não monta nada — o valor não pode existir no HTML
 * de quem não tem sessão. O blur do olho é só visual (ombro-surfer).
 *
 * A tela deslogada deve buscar `/api/public/products` (sem `preco`).
 * Passar um número aqui com sessão nula ainda não renderiza, mas o
 * número viajaria no payload RSC: não passe.
 */
export function Price({ value, suffix, original, className }: PriceProps) {
  const { logado, ocultarPrecos } = useSession();

  if (!logado || value == null || !Number.isFinite(value)) return null;

  const emPromocao = original != null && original > value;

  return (
    <span
      className={cn(
        'inline-flex items-baseline gap-1 font-extrabold text-ink transition-[filter] duration-[250ms]',
        ocultarPrecos && 'blur-[7px] select-none',
        className,
      )}
    >
      {emPromocao ? (
        <s className="text-[0.7em] font-semibold text-muted">{formatBRL(original)}</s>
      ) : null}
      {formatBRL(value)}
      {suffix ? (
        <span className="text-[12px] font-semibold text-muted">{suffix}</span>
      ) : null}
    </span>
  );
}
