'use client';

import { FormEvent, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CaretDown, MagnifyingGlass } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';
import { useSession } from '@/features/auth/session-provider';
import { PlateSearch } from './PlateSearch';

export type SearchBarProps = {
  /** Na home a faixa é maior, duas colunas. Nas demais, uma linha. */
  variant?: 'default' | 'home';
  defaultQuery?: string;
  onSearch?: (query: string) => void;
  onPlateSearch?: (placa: string) => void;
};

export function SearchBar({
  variant,
  defaultQuery,
  onSearch,
  onPlateSearch,
}: SearchBarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const { logado } = useSession();
  const modo = variant ?? (pathname === '/' ? 'home' : 'default');

  const [query, setQuery] = useState(defaultQuery ?? params.get('q') ?? '');
  const [placa, setPlaca] = useState('');
  const [montadora, setMontadora] = useState('');
  const [veiculo, setVeiculo] = useState('');

  function buscarTexto(e?: FormEvent) {
    e?.preventDefault();
    const q = query.trim();
    if (onSearch) {
      onSearch(q);
      return;
    }
    const dest = q ? `/busca?q=${encodeURIComponent(q)}` : '/busca';
    router.push(dest);
  }

  function buscarPlaca() {
    const p = placa.trim();
    if (!p) return;
    if (onPlateSearch) {
      onPlateSearch(p);
      return;
    }
    router.push(`/busca?placa=${encodeURIComponent(p)}`);
  }

  const busca = (
    <form onSubmit={buscarTexto} className="flex min-w-0 flex-1 items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por código, aplicação ou descrição"
          className="h-[46px] w-full rounded-[10px] bg-white pl-4 pr-[58px] text-[14px] text-ink outline-none placeholder:text-muted-2"
        />
        <button
          type="submit"
          aria-label="Buscar produtos"
          className="absolute right-0 top-0 flex h-[46px] w-[50px] items-center justify-center rounded-r-[10px] bg-accent text-white transition hover:bg-accent-hover"
        >
          <MagnifyingGlass size={18} weight="bold" />
        </button>
      </div>
      {/* Busca massiva não tem endpoint — o botão fica de fora de propósito. */}
    </form>
  );

  const placaBloco = logado ? (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <PlateSearch value={placa} onChange={setPlaca} onSubmit={buscarPlaca} />
      {/* Lista de montadora/veículo ainda não existe na API; o select
          só segura o valor depois que a placa preencher. */}
      <SelectFantasma
        label="Montadora"
        value={montadora}
        onChange={setMontadora}
      />
      <SelectFantasma
        label="Veículo"
        value={veiculo}
        onChange={setVeiculo}
      />
      <button
        type="button"
        aria-label="Buscar pela placa"
        onClick={buscarPlaca}
        className="flex size-[46px] shrink-0 items-center justify-center rounded-[10px] bg-accent text-white transition hover:bg-accent-hover"
      >
        <MagnifyingGlass size={18} weight="bold" />
      </button>
    </div>
  ) : null;

  if (modo === 'home') {
    return (
      <div className="bg-dark">
        <div
          className={cn(
            'mx-auto grid max-w-container gap-6 px-6 py-6 loja:py-8',
            logado && 'loja:grid-cols-2 loja:gap-10',
          )}
        >
          <div>
            <p className="mb-3 font-mono text-[11px] font-semibold uppercase tracking-[0.20em] text-accent">
              Buscar produtos
            </p>
            {busca}
          </div>
          {logado ? (
            <div className="loja:border-l loja:border-white/10 loja:pl-10">
              <p className="mb-3 font-mono text-[11px] font-semibold uppercase tracking-[0.20em] text-accent">
                Pesquise pela placa
              </p>
              {placaBloco}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-dark">
      <div
        className={cn(
          'mx-auto flex max-w-container flex-col gap-3 px-6 py-3 loja:flex-row loja:items-center loja:gap-4',
        )}
      >
        {busca}
        {logado ? (
          <>
            <span className="hidden h-8 w-px bg-white/10 loja:block" />
            {placaBloco}
          </>
        ) : null}
      </div>
    </div>
  );
}

function SelectFantasma({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative min-w-[140px] flex-1">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="h-[46px] w-full appearance-none rounded-[10px] bg-white px-3 pr-8 text-[13.5px] text-ink outline-none"
      >
        <option value="">{label}</option>
        {value ? <option value={value}>{value}</option> : null}
      </select>
      <CaretDown
        size={12}
        weight="bold"
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-2"
      />
    </div>
  );
}
