'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CaretDown } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';

type Props = {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
  className?: string;
  allowFreeText?: boolean;
};

export function InputSelect({
  label,
  value,
  options,
  onChange,
  className,
  allowFreeText = true,
}: Props) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState(value);

  useEffect(() => {
    setTexto(value);
  }, [value]);

  useEffect(() => {
    if (!aberto) return;
    function fora(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  const filtro = texto.trim().toLocaleLowerCase('pt-BR');
  const lista = options.filter((o) =>
    o.toLocaleLowerCase('pt-BR').includes(filtro),
  );

  function escolher(v: string) {
    onChange(v);
    setTexto(v);
    setAberto(false);
  }

  return (
    <div ref={ref} className={cn('relative min-w-0', className)}>
      <input
        id={id}
        role="combobox"
        aria-label={label}
        aria-expanded={aberto}
        aria-autocomplete="list"
        value={texto}
        placeholder={label}
        autoComplete="off"
        onFocus={() => setAberto(true)}
        onChange={(e) => {
          setTexto(e.target.value);
          setAberto(true);
          if (allowFreeText) onChange(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setAberto(false);
          if (e.key === 'Enter') {
            e.preventDefault();
            if (lista[0]) escolher(lista[0]);
            else if (allowFreeText) {
              onChange(texto.trim());
              setAberto(false);
            }
          }
        }}
        className="h-[46px] w-full rounded-[12px] bg-white px-3 pr-9 text-[13.5px] font-semibold text-ink-2 outline-none"
      />
      <CaretDown
        size={14}
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted"
      />
      {aberto ? (
        <ul
          role="listbox"
          className="absolute z-40 mt-1 max-h-52 w-full overflow-auto rounded-[12px] border border-line bg-white py-1 shadow-card"
        >
          {lista.length === 0 ? (
            <li className="px-3 py-2 text-[13px] text-muted">
              {allowFreeText ? 'Enter para usar o texto' : 'Nada nesta lista'}
            </li>
          ) : (
            lista.map((o) => (
              <li key={o}>
                <button
                  type="button"
                  role="option"
                  aria-selected={o === value}
                  onClick={() => escolher(o)}
                  className="flex w-full px-3 py-2 text-left text-[13.5px] font-semibold text-ink hover:bg-warm-2"
                >
                  {o}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
