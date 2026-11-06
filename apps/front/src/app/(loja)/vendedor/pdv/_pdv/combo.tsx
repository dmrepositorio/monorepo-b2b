'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CaretDown, CircleNotch, MagnifyingGlass, X } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';

/** Sem acento e em maiúsculas: "condição" acha "CONDICAO". */
export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
}

/** Todas as palavras do termo, em qualquer ordem, dentro do texto. */
export function bate(texto: string, termo: string): boolean {
  const alvo = normalizar(texto);
  return normalizar(termo)
    .split(/\s+/)
    .filter(Boolean)
    .every((p) => alvo.includes(p));
}

/**
 * Campo de escolha com busca, pensado para teclado: digita, setas sobem e
 * descem, Enter escolhe, Esc fecha. Serve para lista local (`itens` +
 * `filtrar`) e para busca remota (o pai troca `itens` conforme `onBusca`).
 */
export function Combo<T>({
  itens,
  chave,
  texto,
  render,
  selecionado,
  onEscolher,
  onLimpar,
  onBusca,
  filtrarLocal = true,
  carregando,
  placeholder,
  vazio = 'Nada encontrado.',
  autoFocus,
  inputRef,
}: {
  itens: T[];
  chave: (item: T) => string | number;
  /** Texto pesquisável do item (nome, código, documento…). */
  texto: (item: T) => string;
  render: (item: T) => ReactNode;
  /** Texto mostrado quando já há escolha e o campo está fechado. */
  selecionado?: string | null;
  onEscolher: (item: T) => void;
  onLimpar?: () => void;
  onBusca?: (termo: string) => void;
  filtrarLocal?: boolean;
  carregando?: boolean;
  placeholder: string;
  vazio?: string;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const [termo, setTermo] = useState('');
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const caixa = useRef<HTMLDivElement>(null);
  const lista = useRef<HTMLUListElement>(null);

  // Dentro de um painel que rola, a lista aberta pode nascer fora da vista.
  useEffect(() => {
    if (aberto) lista.current?.scrollIntoView({ block: 'nearest' });
  }, [aberto]);

  const visiveis = (filtrarLocal && termo.trim()
    ? itens.filter((i) => bate(texto(i), termo))
    : itens
  ).slice(0, 80);

  useEffect(() => {
    setAtivo(0);
  }, [termo, itens]);

  useEffect(() => {
    lista.current?.children[ativo]?.scrollIntoView({ block: 'nearest' });
  }, [ativo]);

  useEffect(() => {
    if (!aberto) return;
    function fora(e: MouseEvent) {
      if (!caixa.current?.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  function escolher(item: T) {
    onEscolher(item);
    setTermo('');
    setAberto(false);
  }

  return (
    <div ref={caixa} className="relative">
      <MagnifyingGlass
        size={17}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
      />
      <input
        ref={inputRef}
        autoFocus={autoFocus}
        value={aberto ? termo : selecionado ?? termo}
        placeholder={selecionado ?? placeholder}
        onFocus={() => {
          setAberto(true);
          onBusca?.(termo);
        }}
        onChange={(e) => {
          setTermo(e.target.value);
          setAberto(true);
          onBusca?.(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setAberto(true);
            setAtivo((a) => Math.min(a + 1, visiveis.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setAtivo((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const item = visiveis[ativo];
            if (aberto && item) escolher(item);
          } else if (e.key === 'Escape') {
            setAberto(false);
          }
        }}
        className={cn(
          'h-control w-full rounded-control border border-line-strong bg-card pl-9 pr-9 text-[14px] text-ink outline-none transition placeholder:text-muted focus:border-accent',
          selecionado && !aberto && 'font-bold',
        )}
        autoComplete="off"
      />
      <span className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center text-muted">
        {carregando ? (
          <CircleNotch size={16} className="animate-spin" />
        ) : selecionado && onLimpar && !aberto ? (
          <button type="button" aria-label="Limpar" onClick={onLimpar}>
            <X size={15} />
          </button>
        ) : (
          <CaretDown size={15} />
        )}
      </span>
      {aberto ? (
        <ul
          ref={lista}
          className="absolute inset-x-0 top-[calc(100%+4px)] z-40 max-h-[320px] overflow-y-auto rounded-control border border-line bg-card py-1 shadow-float"
        >
          {visiveis.length === 0 ? (
            <li className="px-3 py-2.5 text-[13px] text-muted">
              {carregando ? 'Buscando…' : vazio}
            </li>
          ) : (
            visiveis.map((item, i) => (
              <li key={chave(item)}>
                <button
                  type="button"
                  onMouseEnter={() => setAtivo(i)}
                  onClick={() => escolher(item)}
                  className={cn(
                    'block w-full px-3 py-2 text-left',
                    i === ativo ? 'bg-accent-soft' : 'hover:bg-warm-2',
                  )}
                >
                  {render(item)}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
