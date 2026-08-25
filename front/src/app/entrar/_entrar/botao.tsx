import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export function BotaoPrimario({
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="submit"
      className={cn(
        'flex h-control-lg w-full items-center justify-center rounded-control-lg bg-accent text-[14px] font-extrabold text-white shadow-accent transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
