'use client';

import { useRef, type ReactNode, type RefObject } from 'react';
import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';

/** Setas do carrossel da home — o passo é em px, não em “página”. */
export function useFaixa(passoPx = 320) {
  const ref = useRef<HTMLDivElement>(null);
  function ir(dir: -1 | 1) {
    ref.current?.scrollBy({ left: dir * passoPx, behavior: 'smooth' });
  }
  return { ref, ir };
}

export function BotoesFaixa({
  ir,
  className,
}: {
  ir: (dir: -1 | 1) => void;
  className?: string;
}) {
  return (
    <div className={cn('flex gap-2', className)}>
      <Botao direcao="prev" onClick={() => ir(-1)} />
      <Botao direcao="next" onClick={() => ir(1)} />
    </div>
  );
}

function Botao({
  direcao,
  onClick,
}: {
  direcao: 'prev' | 'next';
  onClick: () => void;
}) {
  const Icon = direcao === 'prev' ? CaretLeft : CaretRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={direcao === 'prev' ? 'Anterior' : 'Próximo'}
      className="flex h-[38px] w-[38px] items-center justify-center rounded-pill border border-line-strong bg-card text-ink-2 transition-colors hover:border-accent hover:text-accent"
    >
      <Icon size={15} />
    </button>
  );
}

export function Faixa({
  faixaRef,
  children,
  className,
}: {
  faixaRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      ref={faixaRef}
      className={cn(
        'flex gap-5 overflow-x-auto scroll-smooth pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {children}
    </div>
  );
}
