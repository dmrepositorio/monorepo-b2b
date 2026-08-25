'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MagnifyingGlass } from '@phosphor-icons/react';
import type { Categoria } from '@/lib/api/types';
import { Checkbox } from '@/components/ui/Checkbox';
import { FiltrosBusca, hrefBusca, type MarcaFacet } from './query';

type Props = {
  atual: FiltrosBusca;
  marcas: MarcaFacet[];
  marcasOk: boolean;
  segmentos: Categoria[];
};

export function Filtros({ atual, marcas, marcasOk, segmentos }: Props) {
  const router = useRouter();
  const [palavra, setPalavra] = useState(atual.q);

  function ir(patch: Partial<FiltrosBusca>) {
    // Placa usa outro endpoint (`/catalog/parts`). Filtro de texto/marca/grupo
    // troca a fonte — a placa sai da URL para não ignorar o clique.
    router.push(hrefBusca({ ...atual, placa: '', ...patch }));
  }

  function buscarPalavra(e: FormEvent) {
    e.preventDefault();
    ir({ q: palavra.trim() });
  }

  return (
    <aside className="flex flex-col gap-4">
      <article className="rounded-card border border-line bg-card p-4 shadow-card">
        <h2 className="mb-3 font-mono text-[11px] font-extrabold uppercase tracking-[0.14em] text-muted">
          Filtros
        </h2>
        <form onSubmit={buscarPalavra} className="relative">
          <input
            type="search"
            value={palavra}
            onChange={(e) => setPalavra(e.target.value)}
            placeholder="Palavra-chave"
            className="h-control w-full rounded-control border border-line-strong bg-white pl-3 pr-11 text-[13.5px] text-ink outline-none placeholder:text-muted-2"
          />
          <button
            type="submit"
            aria-label="Filtrar por palavra-chave"
            className="absolute right-1 top-1 flex size-9 items-center justify-center rounded-[8px] text-accent transition hover:bg-accent-soft"
          >
            <MagnifyingGlass size={16} weight="bold" />
          </button>
        </form>
        {/* Ordenação por preço/estoque não existe na API — o select fica de fora. */}
        {/* Toggle PROMOÇÃO não tem flag no produto — não renderiza. */}
      </article>

      <article className="rounded-card border border-line bg-card p-4 shadow-card">
        <h2 className="mb-3 font-mono text-[11px] font-extrabold uppercase tracking-[0.14em] text-muted">
          Marcas
        </h2>
        {marcasOk && marcas.length > 0 ? (
          <ul className="flex max-h-[280px] flex-col gap-2 overflow-y-auto pr-1">
            {marcas.map((m) => {
              const ativo = atual.marca === m.nome;
              return (
                <li key={m.nome}>
                  <Checkbox
                    checked={ativo}
                    onChange={() => ir({ marca: ativo ? '' : m.nome })}
                    label={`${m.nome} (${m.produtos})`}
                    className="w-full"
                  />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-[12.5px] text-muted">
            {marcasOk
              ? 'Nenhuma marca na facet.'
              : 'Lista de marcas indisponível.'}
          </p>
        )}
        {/* GET /brands pode ainda não estar no AppModule; o card fica de pé. */}
      </article>

      <article className="rounded-card border border-line bg-card p-4 shadow-card">
        <h2 className="mb-3 font-mono text-[11px] font-extrabold uppercase tracking-[0.14em] text-muted">
          Segmentos
        </h2>
        {segmentos.length > 0 ? (
          <ul className="flex max-h-[280px] flex-col gap-2 overflow-y-auto pr-1">
            {segmentos.map((s) => {
              const codigo = String(s.codigo);
              const ativo = atual.grupo === codigo;
              return (
                <li key={s.nome}>
                  <Checkbox
                    checked={ativo}
                    onChange={() => ir({ grupo: ativo ? '' : codigo })}
                    label={s.nome}
                    className="w-full"
                  />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-[12.5px] text-muted">Nenhum segmento carregado.</p>
        )}
        {/* A busca aceita um codgrupoprod por vez; usamos o `codigo` (primeiro
            nó do nome). Os demais em `codigos[]` ficam de fora. */}
      </article>
    </aside>
  );
}
