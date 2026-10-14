'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DotsThreeVertical } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import { ApiRequestError } from '@/lib/api/unwrap';
import type { Visita } from '@/lib/api/types';

/** Menu da visita: as mesmas ações do app. */
export function AcoesVisita({ visita, podeCadastrar }: { visita: Visita; podeCadastrar: boolean }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    function fora(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  async function executar(fn: () => Promise<unknown>) {
    setAberto(false);
    setOcupado(true);
    try {
      await fn();
      router.refresh();
    } catch (err) {
      alert(err instanceof ApiRequestError ? err.message : 'Não foi possível salvar.');
    } finally {
      setOcupado(false);
    }
  }

  const status = (s: Visita['status']) => () =>
    apiClient(`/visits/${visita.id}`, { method: 'PUT', body: { status: s } });

  const item =
    'block w-full px-3 py-2 text-left text-[14px] font-semibold text-ink-2 hover:bg-warm-2 hover:text-ink';

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Ações da visita"
        disabled={ocupado}
        onClick={() => setAberto((v) => !v)}
        className="flex h-9 w-9 items-center justify-center rounded-pill border border-line text-ink-2 hover:bg-warm-2 disabled:opacity-50"
      >
        <DotsThreeVertical size={18} weight="bold" />
      </button>
      {aberto ? (
        <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-[220px] overflow-hidden rounded-card border border-line bg-card py-1 shadow-float">
          {!visita.codparc && podeCadastrar ? (
            <Link
              className={item}
              href={`/vendedor/clientes/novo?${new URLSearchParams({
                nome: visita.customer_name,
                telefone: visita.phone ?? '',
                visita: String(visita.id),
              })}`}
            >
              Cadastrar como cliente
            </Link>
          ) : null}
          {visita.status === 'scheduled' ? (
            <>
              <button type="button" className={item} onClick={() => executar(status('done'))}>
                Marcar como realizada
              </button>
              <button type="button" className={item} onClick={() => executar(status('canceled'))}>
                Cancelar
              </button>
            </>
          ) : (
            <button type="button" className={item} onClick={() => executar(status('scheduled'))}>
              Reabrir
            </button>
          )}
          <Link className={item} href={`/vendedor/visitas/${visita.id}`}>
            Editar
          </Link>
          <button
            type="button"
            className={`${item} text-danger hover:text-danger`}
            onClick={() => {
              if (confirm(`Excluir a visita de ${visita.customer_name}?`)) {
                void executar(() => apiClient(`/visits/${visita.id}`, { method: 'DELETE' }));
              }
            }}
          >
            Excluir
          </button>
        </div>
      ) : null}
    </div>
  );
}
