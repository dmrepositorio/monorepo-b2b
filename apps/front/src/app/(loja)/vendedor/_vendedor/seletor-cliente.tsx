'use client';

import { useEffect, useRef, useState } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { ApiRequestError } from '@/lib/api/unwrap';
import type { ClienteSessao } from '@/lib/api/types';
import { campo } from './ui';

/**
 * Seletor de cliente do app: abre com a carteira e, digitando, busca em toda
 * a base (código, CNPJ/CPF ou razão social).
 */
export function SeletorCliente({
  codvend,
  onEscolher,
}: {
  codvend: number;
  onEscolher: (cliente: ClienteSessao) => void;
}) {
  const [termo, setTermo] = useState('');
  const [aberto, setAberto] = useState(false);
  const [lista, setLista] = useState<ClienteSessao[]>([]);
  const [carregando, setCarregando] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    let cancelado = false;
    const t = setTimeout(async () => {
      setCarregando(true);
      try {
        const busca = termo.trim();
        const r = busca
          ? await apiClient<ClienteSessao[]>(`/customers?search=${encodeURIComponent(busca)}`)
          : await apiClient<ClienteSessao[]>(`/customers/seller/${codvend}`);
        if (!cancelado) setLista(r);
      } catch (err) {
        // 404 é "nenhum cliente com esse termo".
        if (!cancelado && err instanceof ApiRequestError) setLista([]);
      } finally {
        if (!cancelado) setCarregando(false);
      }
    }, 350);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [termo, aberto, codvend]);

  useEffect(() => {
    if (!aberto) return;
    function fora(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  return (
    <div ref={ref} className="relative">
      <MagnifyingGlass
        size={18}
        className="pointer-events-none absolute left-3.5 top-[23px] -translate-y-1/2 text-muted"
      />
      <input
        className={`${campo} pl-10`}
        placeholder="Código, CNPJ/CPF ou razão social"
        value={termo}
        onFocus={() => setAberto(true)}
        onChange={(e) => {
          setTermo(e.target.value);
          setAberto(true);
        }}
      />
      {aberto ? (
        <ul className="absolute inset-x-0 top-[calc(100%+6px)] z-30 max-h-[300px] overflow-y-auto rounded-card border border-line bg-card py-1 shadow-float">
          {carregando && lista.length === 0 ? (
            <li className="px-3.5 py-2.5 text-[13px] text-muted">Buscando…</li>
          ) : lista.length === 0 ? (
            <li className="px-3.5 py-2.5 text-[13px] text-muted">Nenhum cliente encontrado.</li>
          ) : (
            lista.slice(0, 50).map((c) => (
              <li key={c.codparc}>
                <button
                  type="button"
                  className="block w-full px-3.5 py-2 text-left hover:bg-warm-2"
                  onClick={() => {
                    onEscolher(c);
                    setAberto(false);
                    setTermo('');
                  }}
                >
                  <span className="block truncate text-[14px] font-bold text-ink">{c.nomeparc}</span>
                  <span className="block text-[12px] text-muted">
                    <span className="font-mono">#{c.codparc}</span> · {c.cgc_cpf}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
