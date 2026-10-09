'use client';

import { FormEvent, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MagnifyingGlass, Sidebar, X } from '@phosphor-icons/react';
import type { Categoria } from '@/lib/api/types';
import { Checkbox } from '@/components/ui/Checkbox';
import { useBuscaStore } from '@/features/busca/busca.store';
import { FiltrosBusca, filtrosAtivos, hrefBusca, type MarcaFacet } from './query';

type Props = {
  atual: FiltrosBusca;
  marcas: MarcaFacet[];
  marcasOk: boolean;
  segmentos: Categoria[];
  logado: boolean;
  onMinimize?: () => void;
};

const campo =
  'h-9 w-full rounded-[8px] border border-line bg-white px-3 text-[13px] text-ink outline-none';

export function Filtros({
  atual,
  marcas,
  marcasOk,
  segmentos,
  logado,
  onMinimize,
}: Props) {
  const router = useRouter();
  const salvar = useBuscaStore((s) => s.salvar);
  const [rascunho, setRascunho] = useState({
    q: atual.q,
    marca: atual.marca,
    grupo: atual.grupo,
    soEstoque: atual.soEstoque,
    precoMin: atual.precoMin,
    precoMax: atual.precoMax,
  });
  const [buscaMarca, setBuscaMarca] = useState('');

  const marcasFiltradas = useMemo(() => {
    const t = buscaMarca.trim().toLocaleLowerCase('pt-BR');
    if (!t) return marcas.slice(0, 12);
    return marcas
      .filter((m) => m.nome.toLocaleLowerCase('pt-BR').includes(t))
      .slice(0, 20);
  }, [marcas, buscaMarca]);

  function patch(parcial: Partial<typeof rascunho>) {
    setRascunho((a) => ({ ...a, ...parcial }));
  }

  function destino(extra: Partial<FiltrosBusca> = {}) {
    return {
      ...atual,
      q: rascunho.q.trim(),
      marca: rascunho.marca,
      grupo: rascunho.grupo,
      soEstoque: rascunho.soEstoque,
      precoMin: rascunho.precoMin,
      precoMax: rascunho.precoMax,
      ...extra,
    };
  }

  function aplicar() {
    const f = destino();
    salvar(f);
    router.push(hrefBusca(f));
  }

  function limpar() {
    const f = destino({
      q: '',
      marca: '',
      grupo: '',
      placa: '',
      montadora: '',
      veiculo: '',
      soEstoque: false,
      precoMin: '',
      precoMax: '',
    });
    setRascunho({
      q: '',
      marca: '',
      grupo: '',
      soEstoque: false,
      precoMin: '',
      precoMax: '',
    });
    salvar(f);
    router.push(hrefBusca(f));
  }

  function tirarChip(chave: keyof FiltrosBusca) {
    const f = destino({ [chave]: chave === 'soEstoque' ? false : '' });
    salvar(f);
    router.push(hrefBusca(f));
  }

  const chips = [
    atual.q ? { k: 'q' as const, t: atual.q } : null,
    atual.marca ? { k: 'marca' as const, t: atual.marca } : null,
    atual.grupo
      ? {
          k: 'grupo' as const,
          t: segmentos.find((s) => String(s.codigo) === atual.grupo)?.nome ?? atual.grupo,
        }
      : null,
    atual.montadora ? { k: 'montadora' as const, t: atual.montadora } : null,
    atual.veiculo ? { k: 'veiculo' as const, t: atual.veiculo } : null,
    atual.soEstoque ? { k: 'soEstoque' as const, t: 'Em estoque' } : null,
    atual.precoMin ? { k: 'precoMin' as const, t: `Mín ${atual.precoMin}` } : null,
    atual.precoMax ? { k: 'precoMax' as const, t: `Máx ${atual.precoMax}` } : null,
  ].filter(Boolean) as Array<{ k: keyof FiltrosBusca; t: string }>;

  return (
    <aside className="w-full shrink-0 loja:w-[18rem] loja:max-w-[18rem]">
      <div className="rounded-card border border-line bg-card shadow-card">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-[16px] font-semibold text-ink">Filtros</h2>
          {onMinimize ? (
            <button
              type="button"
              onClick={onMinimize}
              aria-label="Ocultar filtros"
              className="flex h-7 w-7 items-center justify-center rounded-[8px] text-muted hover:bg-warm-2"
            >
              <Sidebar size={16} />
            </button>
          ) : null}
        </div>

        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            aplicar();
          }}
          className="max-h-[calc(100vh-12rem)] space-y-5 overflow-y-auto px-4 py-4"
        >
          {chips.length > 0 ? (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[12px] font-semibold text-ink">Filtros ativos</p>
                <button
                  type="button"
                  onClick={limpar}
                  className="text-[12px] font-semibold text-muted hover:text-ink"
                >
                  Limpar tudo
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {chips.map((c) => (
                  <button
                    key={c.k}
                    type="button"
                    onClick={() => tirarChip(c.k)}
                    className="inline-flex items-center gap-1 rounded-pill border border-line px-2.5 py-1 text-[12px] font-semibold text-ink"
                  >
                    {c.t}
                    <X size={10} />
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {logado ? (
            <div>
              <p className="mb-2 text-[13px] font-semibold text-ink">Preço</p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  inputMode="numeric"
                  placeholder="Mínimo"
                  value={rascunho.precoMin}
                  onChange={(e) => patch({ precoMin: e.target.value.replace(/\D/g, '') })}
                  className={campo}
                />
                <input
                  inputMode="numeric"
                  placeholder="Máximo"
                  value={rascunho.precoMax}
                  onChange={(e) => patch({ precoMax: e.target.value.replace(/\D/g, '') })}
                  className={campo}
                />
              </div>
            </div>
          ) : null}

          <div>
            <p className="mb-2 text-[13px] font-semibold text-ink">Marca</p>
            <div className="relative mb-2">
              <MagnifyingGlass
                size={14}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                value={buscaMarca}
                onChange={(e) => setBuscaMarca(e.target.value)}
                placeholder="Buscar marcas"
                className={`${campo} pl-8`}
              />
            </div>
            {marcasOk ? (
              <ul className="flex max-h-[220px] flex-col gap-2 overflow-y-auto">
                {marcasFiltradas.map((m) => (
                  <li key={m.nome}>
                    <Checkbox
                      checked={rascunho.marca === m.nome}
                      onChange={() =>
                        patch({ marca: rascunho.marca === m.nome ? '' : m.nome })
                      }
                      label={`${m.nome} (${m.produtos})`}
                      className="w-full"
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-muted">Lista de marcas indisponível.</p>
            )}
          </div>

          <div>
            <p className="mb-2 text-[13px] font-semibold text-ink">Segmento</p>
            <ul className="flex max-h-[200px] flex-col gap-2 overflow-y-auto">
              {segmentos.map((s) => {
                const codigo = String(s.codigo);
                return (
                  <li key={s.codigo}>
                    <Checkbox
                      checked={rascunho.grupo === codigo}
                      onChange={() =>
                        patch({ grupo: rascunho.grupo === codigo ? '' : codigo })
                      }
                      label={s.nome}
                      className="w-full"
                    />
                  </li>
                );
              })}
            </ul>
          </div>

          {logado ? (
            <label className="flex items-center justify-between gap-3 text-[13px] font-semibold text-ink">
              Só em estoque
              <input
                type="checkbox"
                checked={rascunho.soEstoque}
                onChange={(e) => patch({ soEstoque: e.target.checked })}
                className="h-5 w-9 accent-accent"
              />
            </label>
          ) : null}

          <button
            type="submit"
            className="flex h-11 w-full items-center justify-center rounded-[10px] bg-ink text-[13px] font-bold text-white"
          >
            {filtrosAtivos(destino()) ? 'Aplicar filtros' : 'Aplicar'}
          </button>
        </form>
      </div>
    </aside>
  );
}
