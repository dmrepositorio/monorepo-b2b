import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** Cabeçalho das telas do vendedor, no desenho de /pedidos. */
export function CabecalhoVendedor({
  rotulo = 'ÁREA DO VENDEDOR',
  titulo,
  acao,
}: {
  rotulo?: string;
  titulo: string;
  acao?: ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="font-mono text-[11px] font-semibold tracking-[.22em] text-accent">
          {rotulo}
        </p>
        <h1 className="mt-1.5 text-[26px] font-extrabold tracking-[-.01em] text-ink">
          {titulo}
        </h1>
      </div>
      {acao}
    </header>
  );
}

export function Cartao({
  titulo,
  children,
  className,
  acao,
}: {
  titulo?: string;
  children: ReactNode;
  className?: string;
  acao?: ReactNode;
}) {
  return (
    <section className={cn('rounded-card border border-line bg-card p-5', className)}>
      {titulo ? (
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-extrabold text-ink">{titulo}</h2>
          {acao}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Erro({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-control bg-danger-soft px-4 py-3 text-[13.5px] font-semibold text-danger">
      {children}
    </p>
  );
}

export const botaoPrimario =
  'inline-flex h-control-sm items-center justify-center gap-2 rounded-control bg-accent px-4 text-[13px] font-extrabold text-white shadow-accent-sm transition hover:brightness-95 disabled:opacity-60';

export const botaoSecundario =
  'inline-flex h-control-sm items-center justify-center gap-2 rounded-control border border-line-strong bg-card px-4 text-[13px] font-extrabold text-ink-2 transition hover:border-disabled disabled:opacity-60';

export const campo =
  'h-control w-full rounded-control border border-line-strong bg-card px-3.5 text-[14px] text-ink outline-none transition focus:border-accent disabled:bg-warm-1 disabled:text-muted';

export function Rotulo({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-[12.5px] font-bold text-ink-2">
      {children}
    </label>
  );
}

export function Linha({ rotulo, valor }: { rotulo: string; valor: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-t border-line-soft py-2 text-[13.5px] first:border-t-0">
      <span className="text-muted">{rotulo}</span>
      <span className="text-right font-semibold text-ink">{valor || '—'}</span>
    </div>
  );
}

/** "AAAA-MM-DD..." → "DD/MM/AAAA" sem passar por Date (sem fuso). */
export function dataBr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return dia && mes && ano ? `${dia}/${mes}/${ano}` : iso;
}

export function documentoFormatado(doc: string | null | undefined): string {
  const d = (doc ?? '').replace(/\D/g, '');
  if (d.length === 14) {
    return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  if (d.length === 11) {
    return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  }
  return doc ?? '—';
}
