import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type PillVariant = 'default' | 'accent' | 'soft' | 'muted' | 'success';

export type PillProps = {
  children: ReactNode;
  variant?: PillVariant;
  active?: boolean;
  className?: string;
  onClick?: () => void;
};

const VARIANTS: Record<PillVariant, string> = {
  default: 'bg-warm-2 text-ink-2',
  accent: 'bg-accent text-white',
  soft: 'bg-accent-soft text-accent-ink',
  muted: 'bg-warm-1 text-muted',
  success: 'bg-success/10 text-success',
};

export function Pill({
  children,
  variant = 'default',
  active,
  className,
  onClick,
}: PillProps) {
  const Comp = onClick ? 'button' : 'span';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'inline-flex h-[38px] items-center rounded-pill px-4 text-[12px] font-extrabold uppercase tracking-[0.06em]',
        active ? VARIANTS.accent : VARIANTS[variant],
        onClick && 'transition hover:bg-warm-3',
        className,
      )}
    >
      {children}
    </Comp>
  );
}
