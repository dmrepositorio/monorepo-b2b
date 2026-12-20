'use client';

import Link from 'next/link';
import type { Categoria } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';

const LIMITE_HOME = 5;

const ICONES: { teste: RegExp; src: string }[] = [
  { teste: /frei|pastilh|disco|lonas?/, src: '/cats/ico-cat-freios.png' },
  { teste: /motor|pist[aã]o|comando|virabrequim/, src: '/cats/ico-cat-motor.png' },
  { teste: /suspens|amortec|mola|bandeja/, src: '/cats/ico-cat-suspensao.png' },
  { teste: /filtro/, src: '/cats/ico-cat-filtros.png' },
  { teste: /eletr|inje[cç][aã]o|sensor|chicote|igni[cç]|vela/, src: '/cats/ico-cat-eletrica.png' },
  { teste: /dire[cç][aã]o|barra|terminal/, src: '/cats/ico-cat-direcao.png' },
  { teste: /ar[\s-]?condicion|ventila[cç]|radiador/, src: '/cats/ico-cat-ar.png' },
  { teste: /acess[oó]rio|oficina|ferrament/, src: '/cats/ico-cat-oficina.png' },
];

/**
 * Ícone da categoria pelo nome. Sem correspondência, a Social usa o de
 * oficina; outra empresa recebe nulo e o círculo mostra a inicial.
 */
function iconeDe(nome: string, iconesDeLinha: boolean): string | null {
  const n = nome.toLocaleLowerCase('pt-BR');
  const achado = ICONES.find((i) => i.teste.test(n))?.src;
  return achado ?? (iconesDeLinha ? '/cats/ico-cat-oficina.png' : null);
}

function tituloCategoria(nome: string) {
  return nome
    .toLocaleLowerCase('pt-BR')
    .replace(/(^|[\s/])\S/g, (letra) => letra.toLocaleUpperCase('pt-BR'));
}

function cincoDaHome(categorias: Categoria[]): Categoria[] {
  const comIcone = categorias.filter((c) =>
    ICONES.some((i) => i.teste.test(c.nome.toLocaleLowerCase('pt-BR'))),
  );
  return (comIcone.length >= LIMITE_HOME ? comIcone : categorias).slice(0, LIMITE_HOME);
}

export function CarrosselCategorias({
  categorias,
  iconesDeLinha = true,
}: {
  categorias: Categoria[];
  /** Instância da Social: categoria sem ícone próprio cai no de oficina. */
  iconesDeLinha?: boolean;
}) {
  const lista = cincoDaHome(categorias);

  return (
    <section aria-labelledby="home-categorias">
      <div className="flex items-end justify-between gap-5">
        <h2
          id="home-categorias"
          className="text-[22px] font-extrabold tracking-tight text-ink"
        >
          Categorias
        </h2>
        {categorias.length > LIMITE_HOME ? (
          <Link
            href="/busca"
            className="text-[13px] font-semibold text-accent transition hover:text-accent-ink"
          >
            Ver todas
          </Link>
        ) : null}
      </div>

      {lista.length === 0 ? (
        <EmptyState
          title="Categorias indisponíveis"
          description="Não foi possível carregar os grupos de produto."
        />
      ) : (
        <div className="grid grid-cols-2 gap-6 px-1 pb-2 pt-[22px] sm:grid-cols-3 loja:grid-cols-5">
          {lista.map((c) => (
            <Link
              key={c.codigo}
              href={`/busca?grupo=${c.codigo}`}
              className="group flex flex-col items-center gap-2.5 text-ink transition-transform duration-[180ms] hover:-translate-y-[3px]"
            >
              <span className="flex h-24 w-24 shrink-0 items-center justify-center overflow-visible rounded-full border border-line bg-white p-5 shadow-[0_8px_24px_rgba(17,19,24,.08)] transition-all duration-[180ms] group-hover:border-accent">
                {(() => {
                  const icone = iconeDe(c.nome, iconesDeLinha);
                  return icone ? (
                    <img
                      src={`${icone}?v=3`}
                      alt=""
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span aria-hidden className="text-[30px] font-black italic uppercase text-accent">
                      {c.nome.trim().charAt(0)}
                    </span>
                  );
                })()}
              </span>
              <span className="text-center text-[13px] font-bold leading-tight">
                {tituloCategoria(c.nome)}
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
