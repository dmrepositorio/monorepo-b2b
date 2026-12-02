'use client';

import { useId, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { CalendarBlank, CircleNotch } from '@phosphor-icons/react';
import { campo } from '../../_vendedor/ui';
import type { OpcaoMes } from './meses';

/**
 * Seletor dos últimos 12 meses (corrente + 11 anteriores).
 * Atualiza `?mes=AAAA-MM` na URL para o Server Component refazer a consulta
 * usando o `codvend` da sessão no servidor.
 */
export function SeletorMes({
  opcoes,
  selecionado,
}: {
  opcoes: OpcaoMes[];
  selecionado: string;
}) {
  const id = useId();
  const router = useRouter();
  const pathname = usePathname();
  const [pendente, iniciar] = useTransition();

  const existeNasOpcoes = opcoes.some((o) => o.valor === selecionado);

  function aoTrocar(novoMes: string) {
    if (novoMes === selecionado) return;
    const qs = new URLSearchParams({ mes: novoMes });
    iniciar(() => {
      router.replace(`${pathname}?${qs.toString()}`, { scroll: false });
    });
  }

  return (
    <div className="flex flex-col gap-1 sm:min-w-[260px]">
      <label
        htmlFor={id}
        className="flex items-center gap-1.5 text-[12px] font-bold text-muted"
      >
        <CalendarBlank size={14} aria-hidden />
        <span>Mês de referência</span>
        {pendente ? (
          <CircleNotch
            size={14}
            className="ml-auto animate-spin text-accent"
            aria-label="Carregando mês selecionado"
          />
        ) : null}
      </label>
      <select
        id={id}
        aria-label="Mês de referência"
        value={selecionado}
        disabled={pendente}
        onChange={(e) => aoTrocar(e.target.value)}
        className={`${campo} h-control-sm cursor-pointer pr-8 text-[13.5px] font-semibold`}
      >
        {!existeNasOpcoes ? (
          <option value={selecionado} disabled>
            {selecionado} (fora do intervalo)
          </option>
        ) : null}
        {opcoes.map((opcao) => (
          <option key={opcao.valor} value={opcao.valor}>
            {opcao.atual ? `${opcao.rotulo} (mês atual)` : opcao.rotulo}
          </option>
        ))}
      </select>
    </div>
  );
}
