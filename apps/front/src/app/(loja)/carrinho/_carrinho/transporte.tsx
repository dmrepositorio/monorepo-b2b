'use client';

import { useEffect, useState } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import type { Transportadora } from '@/lib/api/types';
import { cn } from '@/lib/cn';

export type TipFrete = 'S' | 'N';

/**
 * Etapa 2 não existe no design — deriva do mesmo card.
 * `tipfrete` no ERP: 'S' = por conta do emitente (o padrão da base),
 * 'N' = por conta do destinatário.
 */
export function EtapaTransporte({
  valor,
  onChange,
  transportadora,
  onTransportadora,
}: {
  valor: TipFrete;
  onChange: (tipfrete: TipFrete) => void;
  /** Nula = a do cadastro do cliente, que o ERP preenche sozinho. */
  transportadora: Transportadora | null;
  onTransportadora: (t: Transportadora | null) => void;
}) {
  return (
    <section className="rounded-card border border-line bg-card p-5 shadow-card">
      <h2 className="text-[15px] font-extrabold text-ink">Transporte</h2>
      <p className="mt-1 text-[13px] text-muted">
        Quem paga o frete. Não há calculadora de valor na API — o ERP
        registra só o tipo.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <Opcao
          selecionada={valor === 'S'}
          titulo="Por conta da Social"
          descricao="CIF — o emitente assume o frete (tipfrete S). É o padrão dos pedidos desta base."
          onClick={() => onChange('S')}
        />
        <Opcao
          selecionada={valor === 'N'}
          titulo="Por conta do destinatário"
          descricao="FOB — o cliente assume o frete (tipfrete N)."
          onClick={() => onChange('N')}
        />
      </div>

      <BuscaTransportadora valor={transportadora} onChange={onTransportadora} />
    </section>
  );
}

/** As 610 ativas do ERP, filtradas no servidor enquanto o cliente digita. */
function BuscaTransportadora({
  valor,
  onChange,
}: {
  valor: Transportadora | null;
  onChange: (t: Transportadora | null) => void;
}) {
  const [q, setQ] = useState('');
  const [lista, setLista] = useState<Transportadora[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    const id = setTimeout(async () => {
      try {
        const r = await apiClient<Transportadora[]>(
          `/carriers?search=${encodeURIComponent(q.trim())}&limit=30`,
        );
        if (ativo) {
          setLista(r);
          setErro(null);
        }
      } catch {
        if (ativo) setErro('Não foi possível carregar as transportadoras.');
      }
    }, 300);
    return () => {
      ativo = false;
      clearTimeout(id);
    };
  }, [q]);

  return (
    <div className="mt-6">
      <h3 className="text-[14px] font-extrabold text-ink">Transportadora</h3>
      <p className="mt-1 text-[13px] text-muted">
        Selecionada: <b className="text-ink">{valor ? valor.nomeparc : 'a do seu cadastro'}</b>
        {valor ? (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="ml-2 font-semibold text-accent hover:underline"
          >
            usar a do cadastro
          </button>
        ) : null}
      </p>

      <label className="relative mt-3 block">
        <MagnifyingGlass
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
        />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nome ou CNPJ"
          className="h-11 w-full rounded-control border border-line bg-white pl-9 pr-3 text-[13px] text-ink outline-none placeholder:text-muted-3 focus:border-accent"
        />
      </label>

      {erro ? <p className="mt-3 text-[13px] text-danger">{erro}</p> : null}

      <ul className="mt-3 grid max-h-[300px] gap-2 overflow-y-auto pr-1">
        {lista.map((t) => (
          <li key={t.codparc}>
            <button
              type="button"
              onClick={() => onChange(t)}
              className={cn(
                'w-full rounded-control-lg border px-4 py-2.5 text-left transition',
                valor?.codparc === t.codparc
                  ? 'border-accent bg-accent-soft'
                  : 'border-line bg-warm-4 hover:border-line-strong',
              )}
            >
              <span className="block text-[13.5px] font-bold text-ink">{t.nomeparc}</span>
              {t.cgc_cpf ? (
                <span className="block text-[12px] text-muted">{t.cgc_cpf}</span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Opcao({
  selecionada,
  titulo,
  descricao,
  onClick,
}: {
  selecionada: boolean;
  titulo: string;
  descricao: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-card border px-4 py-4 text-left transition',
        selecionada
          ? 'border-accent bg-accent-soft shadow-accent-sm'
          : 'border-line bg-warm-4 hover:border-line-strong',
      )}
    >
      <span className="block text-[14px] font-extrabold text-ink">{titulo}</span>
      <span className="mt-1 block text-[12.5px] leading-snug text-muted">
        {descricao}
      </span>
    </button>
  );
}
