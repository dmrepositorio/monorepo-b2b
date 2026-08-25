'use client';

import { cn } from '@/lib/cn';

export type PlateSearchProps = {
  value: string;
  onChange: (placa: string) => void;
  onSubmit?: (placa: string) => void;
  className?: string;
  disabled?: boolean;
};

/**
 * Bloco da placa Mercosul. Consulta paga (`GET /api/plate/:placa`) —
 * este componente só captura o texto; quem dispara é a tela.
 */
export function PlateSearch({
  value,
  onChange,
  onSubmit,
  className,
  disabled,
}: PlateSearchProps) {
  return (
    <div
      className={cn(
        'flex h-[46px] w-[132px] shrink-0 flex-col overflow-hidden rounded-[10px] bg-white',
        className,
      )}
    >
      <span className="flex h-[14px] items-center justify-center bg-plate-blue text-[7.5px] font-extrabold tracking-[0.3em] text-white">
        BRASIL
      </span>
      <input
        type="text"
        inputMode="text"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        maxLength={8}
        disabled={disabled}
        value={value}
        placeholder="ABC1D23"
        aria-label="Placa do veículo"
        onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onSubmit?.(value);
        }}
        className="h-full w-full bg-transparent text-center font-mono text-[15px] font-semibold uppercase tracking-wide text-ink outline-none placeholder:text-disabled"
      />
    </div>
  );
}
