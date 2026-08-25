'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CarProfile, MagnifyingGlass, Rows } from '@phosphor-icons/react';
import { useSession } from '@/features/auth/session-provider';
import { PlateSearch } from './PlateSearch';
import { useSugestoes } from './use-sugestoes';
import { CaixaSugestoes } from './CaixaSugestoes';

/**
 * Faixa escura de busca, logo abaixo do header.
 *
 * O design tem duas variantes do mesmo bloco, e as medidas abaixo saem do
 * arquivo (`.design/telas/`), não de aproximação:
 *
 *  • `home`    — grid `1.05fr 1px 1fr`, padding 22px 24px, cada coluna com
 *                título branco de 16.5px/800 e subtítulo cinza de 12.5px, e um
 *                filete vertical translúcido como coluna do meio;
 *  • `default` — uma linha só, padding 18px 24px, sem títulos.
 *
 * Deslogado, some **apenas o campo da placa** (e o "OU" que o antecede): a
 * consulta de placa é paga por chamada, então é benefício de cliente. O resto
 * da coluna — título, montadora, veículo e o botão — continua, porque buscar
 * pelos dados do veículo não custa nada e é o que traz o visitante.
 */

export type SearchBarProps = {
  variant?: 'default' | 'home';
  defaultQuery?: string;
  onSearch?: (query: string) => void;
  onPlateSearch?: (placa: string) => void;
};

const MONTADORAS = [
  'Chevrolet', 'Fiat', 'Ford', 'Honda', 'Hyundai',
  'Mercedes-Benz', 'Renault', 'Toyota', 'Volkswagen',
];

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
  const [aberto, setAberto] = useState(false);
  const caixaRef = useRef<HTMLDivElement>(null);
  const { itens, carregando, minimo } = useSugestoes(aberto ? query : '');
  const [placa, setPlaca] = useState('');
  const [montadora, setMontadora] = useState('');
  const [veiculo, setVeiculo] = useState('');

  // Fecha ao clicar fora: dropdown que só some no Esc prende o usuário.
  useEffect(() => {
    if (!aberto) return;
    function aoClicar(e: MouseEvent) {
      if (!caixaRef.current?.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener('mousedown', aoClicar);
    return () => document.removeEventListener('mousedown', aoClicar);
  }, [aberto]);

  function buscarTexto(e?: FormEvent) {
    e?.preventDefault();
    const q = query.trim();
    setAberto(false);
    if (onSearch) return onSearch(q);
    router.push(q ? `/busca?q=${encodeURIComponent(q)}` : '/busca');
  }

  function buscarPlaca() {
    const p = placa.trim();
    if (!p) return;
    if (onPlateSearch) return onPlateSearch(p);
    router.push(`/busca?placa=${encodeURIComponent(p)}`);
  }

  /** Caixa branca com o botão laranja embutido à direita, e as sugestões. */
  const campoBusca = (
    <div ref={caixaRef} className="relative min-w-0 flex-1">
    <form
      onSubmit={buscarTexto}
      className="flex min-w-0 overflow-hidden rounded-[12px] bg-white"
    >
      <input
        type="search"
        value={query}
        autoComplete="off"
        onFocus={() => setAberto(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setAberto(false);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setAberto(true);
        }}
        placeholder={
          modo === 'home'
            ? 'Ex.: amortecedor dianteiro Gol G5'
            : 'Buscar por nome, marca, código ou fabricante'
        }
        className="h-[46px] min-w-0 flex-1 bg-transparent px-4 text-[14px] text-ink outline-none placeholder:text-[#9AA0A8]"
      />
      <button
        type="submit"
        title="Buscar"
        aria-label="Buscar produtos"
        className="flex w-[50px] shrink-0 items-center justify-center bg-accent text-white transition hover:brightness-[.94]"
      >
        <MagnifyingGlass size={18} />
      </button>
    </form>

    {aberto ? (
      <CaixaSugestoes
        termo={query}
        itens={itens}
        carregando={carregando}
        minimo={minimo}
        aoEscolher={() => setAberto(false)}
      />
    ) : null}
    </div>
  );

  // Não existe endpoint de busca massiva; o botão leva à busca comum.
  const buscaMassiva = (
    <button
      type="button"
      onClick={() => router.push('/busca')}
      className="flex h-[46px] shrink-0 items-center gap-2 whitespace-nowrap rounded-[12px] border border-white/[.22] px-4 text-[13px] font-semibold text-[#E8E6E1] transition-colors hover:border-white/50"
    >
      <Rows size={16} />
      Busca massiva
    </button>
  );

  const selects = (
    <>
      <SelectVeiculo
        label="Montadora"
        value={montadora}
        onChange={setMontadora}
        options={MONTADORAS}
        width={modo === 'home' ? undefined : 150}
      />
      <SelectVeiculo
        label="Veículo"
        value={veiculo}
        onChange={setVeiculo}
        options={[]}
        width={modo === 'home' ? undefined : 130}
      />
      <button
        type="button"
        title="Buscar pelo veículo"
        aria-label="Buscar pelo veículo"
        onClick={buscarPlaca}
        className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[12px] bg-accent text-white transition hover:brightness-[.94]"
      >
        <MagnifyingGlass size={18} />
      </button>
    </>
  );

  if (modo === 'home') {
    return (
      <div className="bg-dark">
        <div className="mx-auto grid max-w-container items-start gap-7 px-6 py-[22px] loja:grid-cols-[1.05fr_1px_1fr]">
          <div>
            <div className="flex items-baseline gap-3">
              <span className="text-[16.5px] font-extrabold text-white">
                Buscar produtos
              </span>
              <span className="text-[12.5px] text-[#8B929C]">
                nome, marca, código ou fabricante
              </span>
            </div>
            <div className="mt-3 flex gap-2.5">
              {campoBusca}
              {buscaMassiva}
            </div>
          </div>

          <div className="hidden self-stretch bg-white/[.12] loja:block" />

          <div>
            <div className="flex items-baseline gap-2.5">
              <CarProfile
                size={19}
                weight="fill"
                color="#EB5A0E"
                className="translate-y-[2px]"
              />
              <span className="text-[16.5px] font-extrabold text-white">
                {logado ? 'Pesquise pela placa' : 'Pesquise pelo veículo'}
              </span>
              <span className="text-[12.5px] text-[#8B929C]">
                {logado ? 'ou pelos dados do veículo' : 'montadora e modelo'}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              {logado ? (
                <>
                  <PlateSearch
                    size="home"
                    value={placa}
                    onChange={setPlaca}
                    onSubmit={buscarPlaca}
                  />
                  <span className="text-[11px] font-extrabold tracking-[.08em] text-[#6E747E]">
                    OU
                  </span>
                </>
              ) : null}
              {selects}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-dark">
      <div className="mx-auto flex max-w-container flex-col gap-3 px-6 py-[18px] loja:flex-row loja:items-center">
        <div className="flex min-w-0 flex-[1.1] gap-3">
          {campoBusca}
          {buscaMassiva}
        </div>
        <span className="hidden w-px self-stretch bg-white/[.12] loja:mx-3 loja:block" />
        <div className="flex flex-wrap items-center gap-3">
          {logado ? (
            <PlateSearch
              value={placa}
              onChange={setPlaca}
              onSubmit={buscarPlaca}
            />
          ) : null}
          {selects}
        </div>
      </div>
    </div>
  );
}

/**
 * Não existe endpoint que liste montadora e modelo; o select segura o valor
 * que a consulta de placa preenche, e a lista fixa é a mesma do design.
 */
function SelectVeiculo({
  label,
  value,
  onChange,
  options,
  width,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  width?: number;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      style={width ? { width } : undefined}
      className="h-[46px] min-w-0 cursor-pointer rounded-[12px] bg-white px-3 text-[13.5px] font-semibold text-ink-2 outline-none loja:flex-1"
    >
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
      {value && !options.includes(value) ? (
        <option value={value}>{value}</option>
      ) : null}
    </select>
  );
}
