'use client';

import { cn } from '@/lib/cn';

export type PlateSearchProps = {
  value: string;
  onChange: (placa: string) => void;
  onSubmit?: (placa: string) => void;
  /** `home` é o bloco maior da faixa dupla; `compacta` é o da faixa de uma linha. */
  size?: 'home' | 'compacta';
  className?: string;
  disabled?: boolean;
};

/**
 * Bloco da placa Mercosul, com a faixa azul "BRASIL".
 *
 * As medidas saem do arquivo do design: moldura de 2px #3A404A, raio 9px, e o
 * número em IBM Plex Mono com `letter-spacing:.1em`. A altura é natural (a
 * faixa azul + o padding do input), não fixa — travar em 46px achata a faixa.
 *
 * A consulta de placa é paga (`GET /api/plate/:placa`), então este componente
 * só captura o texto; quem dispara é a tela.
 */
export function PlateSearch({
  value,
  onChange,
  onSubmit,
  size = 'compacta',
  className,
  disabled,
}: PlateSearchProps) {
  const home = size === 'home';

  return (
    <div
      className={cn(
        'flex shrink-0 flex-col overflow-hidden rounded-[9px] border-2 border-[#3A404A] bg-white',
        home ? 'w-[142px]' : 'w-[132px]',
        className,
      )}
    >
      <span
        className={cn(
          'bg-plate-blue text-center font-extrabold tracking-[.3em] text-white',
          home ? 'px-0 pb-[2px] pt-[3px] text-[8px]' : 'py-[2px] text-[7.5px]',
        )}
      >
        BRASIL
      </span>
      <input
        type="text"
        inputMode="text"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        maxLength={7}
        disabled={disabled}
        value={value}
        placeholder="ABC1D23"
        aria-label="Placa do veículo"
        onChange={(e) =>
          onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
        }
        onKeyDown={(e) => {
          if (e.key === 'Enter') onSubmit?.(value);
        }}
        className={cn(
          'w-full bg-transparent text-center font-mono font-bold uppercase tracking-[.1em] text-ink outline-none placeholder:text-[#9AA0A8]',
          home ? 'px-1 py-1.5 text-[16.5px]' : 'px-1 py-[5px] text-[15px]',
        )}
      />
    </div>
  );
}
