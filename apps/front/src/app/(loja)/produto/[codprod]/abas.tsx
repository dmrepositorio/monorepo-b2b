'use client';

import { useMemo, useState } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { parseAplicacoes } from '@/lib/api/aplicacoes';
import type { Aplicacao } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pill } from '@/components/ui/Pill';
import { BloqueioConsulta } from './bloqueio-consulta';

type Aba = 'aplicacoes' | 'ficha';

const POR_PAGINA = 15;

function configMotor(a: Aplicacao): string {
  return [a.valvulas, a.combustivel, a.turbo ? 'Turbo' : null]
    .filter(Boolean)
    .join(' · ');
}

function textoBusca(a: Aplicacao): string {
  return [
    a.montadora,
    a.veiculo,
    a.modeloMotor,
    a.motor,
    a.valvulas,
    a.combustivel,
    a.turbo ? 'turbo' : null,
    a.anoInicial,
    a.anoFinal,
  ]
    .filter((v) => v != null && v !== '')
    .join(' ')
    .toLowerCase();
}

function celula(valor: string | number | null | undefined) {
  if (valor == null || valor === '') return '—';
  return String(valor);
}

export function Abas({
  caracteristicas,
  complemento,
  ncm,
  grupo,
  unidade,
  logado,
  next,
}: {
  caracteristicas: string | null;
  complemento: string | null | undefined;
  ncm: string | null | undefined;
  grupo: string | null;
  unidade: string | null;
  logado: boolean;
  next: string;
}) {
  const [aba, setAba] = useState<Aba>('aplicacoes');
  const [q, setQ] = useState('');
  const [pagina, setPagina] = useState(1);
  const aplicacoes = useMemo(
    () => parseAplicacoes(caracteristicas),
    [caracteristicas],
  );
  const filtradas = useMemo(() => {
    const termo = q.trim().toLowerCase();
    if (!termo) return aplicacoes;
    return aplicacoes.filter((a) => textoBusca(a).includes(termo));
  }, [aplicacoes, q]);
  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const visiveis = filtradas.slice(
    (paginaAtual - 1) * POR_PAGINA,
    paginaAtual * POR_PAGINA,
  );

  const ficha: { label: string; valor: string; longo?: boolean }[] = [];
  if (ncm) ficha.push({ label: 'NCM', valor: ncm });
  if (complemento) ficha.push({ label: 'Complemento', valor: complemento });
  if (grupo) ficha.push({ label: 'Grupo', valor: grupo });
  if (unidade) ficha.push({ label: 'Unidade', valor: unidade });
  // Mesmo texto do ERP que a aba Aplicações parseia — a ficha mostra a origem.
  if (logado && caracteristicas?.trim()) {
    ficha.push({
      label: 'Características',
      valor: caracteristicas.replace(/\r\n|\r/g, '\n').trim(),
      longo: true,
    });
  }

  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-center gap-2">
        <Pill active={aba === 'aplicacoes'} onClick={() => setAba('aplicacoes')}>
          Aplicações
        </Pill>
        <Pill active={aba === 'ficha'} onClick={() => setAba('ficha')}>
          Ficha técnica
        </Pill>
        {/* Códigos externos omitidos: não há campo na API. */}
      </div>

      {aba === 'aplicacoes' && !logado ? (
        <BloqueioConsulta
          titulo="Aplicações sob consulta"
          texto="Montadora, veículo e motor só entram depois do login."
          next={next}
        />
      ) : aba === 'aplicacoes' ? (
        <div className="mt-5">
          <label className="relative mb-4 block max-w-md">
            <MagnifyingGlass
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPagina(1);
              }}
              placeholder="Filtrar aplicação"
              className="h-11 w-full rounded-control border border-line bg-white pl-9 pr-3 text-[13px] text-ink outline-none placeholder:text-muted-3 focus:border-accent"
            />
          </label>

          {filtradas.length === 0 ? (
            <EmptyState
              title={
                aplicacoes.length === 0
                  ? 'Sem aplicações cadastradas'
                  : 'Nenhuma aplicação com esse filtro'
              }
              description={
                aplicacoes.length === 0
                  ? 'O ERP não trouxe características neste produto.'
                  : 'Tente outro termo (montadora, veículo ou motor).'
              }
            />
          ) : (
            <>
            <div className="overflow-x-auto rounded-card border border-line bg-card">
              <table className="min-w-[760px] w-full text-left text-[13px]">
                <thead className="border-b border-line bg-warm-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-muted">
                  <tr>
                    <th className="px-4 py-3">Montadora</th>
                    <th className="px-4 py-3">Veículo</th>
                    <th className="px-4 py-3">Modelo</th>
                    <th className="px-4 py-3">Motor</th>
                    <th className="px-4 py-3">Config. motor</th>
                    <th className="px-4 py-3">Início</th>
                    <th className="px-4 py-3">Fim</th>
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((a, i) => (
                    <tr
                      key={`${a.montadora}-${a.veiculo}-${a.motor}-${i}`}
                      className="border-b border-line-soft last:border-0"
                    >
                      <td className="px-4 py-2.5 font-semibold text-ink">
                        {celula(a.montadora)}
                      </td>
                      <td className="px-4 py-2.5 text-ink-2">{celula(a.veiculo)}</td>
                      <td className="px-4 py-2.5 text-ink-2">
                        {celula(a.modeloMotor)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[12.5px] text-ink-2">
                        {celula(a.motor)}
                      </td>
                      <td className="px-4 py-2.5 text-muted">
                        {celula(configMotor(a) || null)}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">
                        {celula(a.anoInicial)}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">
                        {celula(a.anoFinal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {totalPaginas > 1 ? (
              <div className="mt-3 flex items-center justify-between gap-3 text-[13px] text-ink-2">
                <span>
                  {filtradas.length} aplicações · página {paginaAtual} de {totalPaginas}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={paginaAtual === 1}
                    onClick={() => setPagina(paginaAtual - 1)}
                    className="h-9 rounded-control border border-line bg-white px-3 font-semibold disabled:opacity-40"
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    disabled={paginaAtual === totalPaginas}
                    onClick={() => setPagina(paginaAtual + 1)}
                    className="h-9 rounded-control border border-line bg-white px-3 font-semibold disabled:opacity-40"
                  >
                    Próxima
                  </button>
                </div>
              </div>
            ) : null}
            </>
          )}
        </div>
      ) : ficha.length === 0 ? (
        <EmptyState
          className="mt-5"
          title="Sem ficha técnica"
          description="Este produto não trouxe NCM, complemento nem características."
        />
      ) : (
        <dl className="mt-5 divide-y divide-line-soft overflow-hidden rounded-card border border-line bg-card">
          {ficha.map((item) => (
            <div
              key={item.label}
              className={
                item.longo
                  ? 'grid gap-2 px-4 py-3 sm:px-5 loja:grid-cols-[140px_1fr] loja:gap-4'
                  : 'grid gap-1 px-4 py-3 sm:grid-cols-[140px_1fr] sm:gap-4 sm:px-5'
              }
            >
              <dt className="text-[12px] font-extrabold uppercase tracking-[0.06em] text-muted">
                {item.label}
              </dt>
              <dd
                className={
                  item.longo
                    ? 'whitespace-pre-wrap text-[13px] leading-relaxed text-ink-2'
                    : 'text-[14px] text-ink'
                }
              >
                {item.valor}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
