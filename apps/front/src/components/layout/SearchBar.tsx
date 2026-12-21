'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CarProfile, MagnifyingGlass, Rows } from '@phosphor-icons/react';
import { useSession } from '@/features/auth/session-provider';
import { useMarca } from '@/features/marca/marca-provider';
import { useBuscaStore } from '@/features/busca/busca.store';
import { InputSelect } from '@/components/ui/InputSelect';
import { MONTADORAS, modelosDaMontadora } from '@/lib/veiculos';
import { hrefBusca } from '@/app/(loja)/busca/query';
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
 * Busca por veículo e placa (montadora, modelo, placa) só existe na loja da
 * Social, que vende autopeças. Outra empresa com nome próprio no painel vê só
 * a busca de produtos: em loja de outro ramo, "montadora" e "Gol G5" não
 * fazem sentido.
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
  const { propria, recursos } = useMarca();
  // Montadora, modelo e placa são do catálogo de autopeças da Social, e
  // dependem do recurso liberado na licença.
  const porVeiculo = !propria && recursos.busca_veiculo !== false;
  const modo = variant ?? (pathname === '/' ? 'home' : 'default');

  const [query, setQuery] = useState(defaultQuery ?? params.get('q') ?? '');
  const [aberto, setAberto] = useState(false);
  const caixaRef = useRef<HTMLDivElement>(null);
  const { itens, carregando, minimo } = useSugestoes(aberto ? query : '');
  const salvarBusca = useBuscaStore((s) => s.salvar);
  const [placa, setPlaca] = useState('');
  const [montadora, setMontadora] = useState(params.get('montadora') ?? '');
  const [veiculo, setVeiculo] = useState(params.get('veiculo') ?? '');

  // Fecha ao clicar fora: dropdown que só some no Esc prende o usuário.
  useEffect(() => {
    if (!aberto) return;
    function aoClicar(e: MouseEvent) {
      if (!caixaRef.current?.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener('mousedown', aoClicar);
    return () => document.removeEventListener('mousedown', aoClicar);
  }, [aberto]);

  function persistir(patch: {
    q?: string;
    placa?: string;
    montadora?: string;
    veiculo?: string;
  }) {
    salvarBusca({
      q: patch.q ?? query.trim(),
      placa: patch.placa ?? placa.trim(),
      montadora: patch.montadora ?? montadora,
      veiculo: patch.veiculo ?? veiculo,
    });
  }

  function buscarTexto(e?: FormEvent) {
    e?.preventDefault();
    const q = query.trim();
    setAberto(false);
    persistir({ q });
    if (onSearch) return onSearch(q);
    router.push(
      hrefBusca({
        q,
        marca: '',
        grupo: '',
        placa: '',
        ordem: 'relevancia',
        montadora,
        veiculo,
        soEstoque: false,
        precoMin: '',
        precoMax: '',
      }),
    );
  }

  function buscarPlaca() {
    const p = placa.trim();
    if (!p) return;
    persistir({ placa: p });
    if (onPlateSearch) return onPlateSearch(p);
    router.push(`/busca?placa=${encodeURIComponent(p)}`);
  }

  function buscarVeiculo() {
    // O único botão laranja da coluna fica ao lado da montadora. Quem digitou
    // a placa clica nele — Enter no campo da placa é fácil de não ver.
    const p = placa.trim();
    if (p) {
      buscarPlaca();
      return;
    }
    const m = montadora.trim();
    const v = veiculo.trim();
    if (!m && !v) return;
    const q = query.trim() || [v, m].filter(Boolean).join(' ');
    persistir({ q, montadora: m, veiculo: v });
    router.push(
      hrefBusca({
        q: logado && m && v ? '' : q,
        marca: '',
        grupo: '',
        placa: '',
        ordem: 'relevancia',
        montadora: m,
        veiculo: v,
        soEstoque: false,
        precoMin: '',
        precoMax: '',
      }),
    );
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
          modo === 'home' && porVeiculo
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
      aria-label="Busca massiva"
      className="flex h-[46px] w-[46px] shrink-0 items-center justify-center gap-2 rounded-[12px] border border-white/[.22] text-[13px] font-semibold text-[#E8E6E1] transition-colors hover:border-white/50 sm:w-auto sm:px-4"
    >
      <Rows size={16} />
      <span className="hidden sm:inline">Busca massiva</span>
    </button>
  );

  const selects = (
    <>
      <InputSelect
        label="Montadora"
        value={montadora}
        options={[...MONTADORAS]}
        onChange={(v) => {
          setMontadora(v);
          if (!modelosDaMontadora(v).includes(veiculo)) setVeiculo('');
        }}
        className={modo === 'home' ? undefined : 'w-[150px]'}
      />
      <InputSelect
        label="Veículo"
        value={veiculo}
        options={modelosDaMontadora(montadora)}
        onChange={setVeiculo}
        className={modo === 'home' ? undefined : 'w-[160px]'}
      />
      <button
        type="button"
        title="Buscar pelo veículo"
        aria-label="Buscar pelo veículo"
        onClick={buscarVeiculo}
        className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[12px] bg-accent text-white transition hover:brightness-[.94]"
      >
        <MagnifyingGlass size={18} />
      </button>
    </>
  );

  if (modo === 'home' && !porVeiculo) {
    return (
      <div className="bg-dark">
        <div className="mx-auto max-w-container px-4 py-4 loja:px-6 loja:py-[22px]">
          <div className="flex items-baseline gap-3">
            <span className="text-[16.5px] font-extrabold text-white">
              Buscar produtos
            </span>
            <span className="hidden text-[12.5px] text-[#8B929C] sm:inline">
              nome, marca, código ou fabricante
            </span>
          </div>
          <div className="mt-3 flex gap-2.5">
            {campoBusca}
            {buscaMassiva}
          </div>
        </div>
      </div>
    );
  }

  if (modo === 'home') {
    return (
      <div className="bg-dark">
        <div className="mx-auto grid max-w-container items-start gap-5 px-4 py-4 loja:grid-cols-[1.05fr_1px_1fr] loja:gap-7 loja:px-6 loja:py-[22px]">
          <div>
            <div className="flex items-baseline gap-3">
              <span className="text-[16.5px] font-extrabold text-white">
                Buscar produtos
              </span>
              <span className="hidden text-[12.5px] text-[#8B929C] sm:inline">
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
                color="rgb(var(--cor-primaria))"
                className="translate-y-[2px]"
              />
              <span className="text-[16.5px] font-extrabold text-white">
                {logado ? 'Pesquise pela placa' : 'Pesquise pelo veículo'}
              </span>
              <span className="hidden text-[12.5px] text-[#8B929C] sm:inline">
                {logado ? 'ou pelos dados do veículo' : 'montadora e modelo'}
              </span>
            </div>
            {/* Placa e veículo na mesma linha no desktop: empilhados, a busca
                da direita ficava uma linha mais alta que a da esquerda. */}
            <div className="mt-3 flex flex-col gap-2.5 loja:flex-row loja:items-center">
              {logado ? (
                <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                  <PlateSearch
                    size="home"
                    value={placa}
                    onChange={setPlaca}
                    onSubmit={buscarPlaca}
                  />
                  <span className="text-[11px] font-extrabold tracking-[.08em] text-[#6E747E]">
                    OU
                  </span>
                </div>
              ) : null}
              <div className="grid min-w-0 grid-cols-[1fr_1fr_46px] items-center gap-2.5 loja:flex-1">
                {selects}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-dark">
      <div className="mx-auto flex max-w-container flex-col gap-3 px-4 py-3.5 loja:flex-row loja:items-center loja:px-6 loja:py-[18px]">
        <div className="flex min-w-0 flex-[1.1] gap-3">
          {campoBusca}
          {buscaMassiva}
        </div>
        {porVeiculo ? (
          <>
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
          </>
        ) : null}
      </div>
    </div>
  );
}

