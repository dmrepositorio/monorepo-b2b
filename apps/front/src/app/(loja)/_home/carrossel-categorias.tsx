'use client';

import Link from 'next/link';
import {
  Barbell,
  CarProfile,
  Disc,
  Engine,
  Gear,
  Headlights,
  Lightning,
  Package,
  Plugs,
  StackSimple,
  SteeringWheel,
  Wind,
  Wrench,
  type Icon,
} from '@phosphor-icons/react';
import type { Categoria } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { BotoesFaixa, Faixa, useFaixa } from './carrossel';

/**
 * A API só manda nome e códigos. O ícone é apresentação do nome,
 * não um campo que exista no TGFGRU.
 */
const ICONES: { teste: RegExp; Icon: Icon }[] = [
  { teste: /frei|pastilh|disco|lonas?/, Icon: Disc },
  { teste: /inje[cç][aã]o|eletr|sensor|chicote/, Icon: Lightning },
  { teste: /c[aâ]mbio|transmiss|embreagem|diferencial/, Icon: Gear },
  { teste: /motor|pist[aã]o|comando|virabrequim/, Icon: Engine },
  { teste: /ar[\s-]?condicion|ventila[cç]|radiador/, Icon: Wind },
  { teste: /farol|lanterna|l[aâ]mpada|ilum/, Icon: Headlights },
  { teste: /vela|igni[cç][aã]o|bobina/, Icon: Plugs },
  { teste: /dire[cç][aã]o|barra|terminal/, Icon: SteeringWheel },
  { teste: /suspens|amortec|mola|bandeja/, Icon: Barbell },
  { teste: /ferrament|oficina/, Icon: Wrench },
  { teste: /acess[oó]rio/, Icon: StackSimple },
  { teste: /linha (leve|pesada|moto)|ve[ií]culo/, Icon: CarProfile },
];

function iconeDe(nome: string): Icon {
  const n = nome.toLocaleLowerCase('pt-BR');
  return ICONES.find((i) => i.teste.test(n))?.Icon ?? Package;
}

function tituloCategoria(nome: string) {
  return nome
    .toLocaleLowerCase('pt-BR')
    .replace(/(^|[\s/])\S/g, (letra) => letra.toLocaleUpperCase('pt-BR'));
}

export function CarrosselCategorias({
  categorias,
}: {
  categorias: Categoria[];
}) {
  const { ref, ir } = useFaixa(220);

  return (
    <section aria-labelledby="home-categorias">
      <div className="flex items-end justify-between gap-5">
        <div>
          <div className="font-mono text-[11px] font-semibold tracking-[.22em] text-accent">
            NAVEGUE POR
          </div>
          <h2
            id="home-categorias"
            className="mt-1.5 text-[26px] font-extrabold tracking-[-.01em] text-ink"
          >
            Categorias
          </h2>
        </div>
        {categorias.length > 0 ? <BotoesFaixa ir={ir} /> : null}
      </div>

      {categorias.length === 0 ? (
        <EmptyState
          title="Categorias indisponíveis"
          description="Não foi possível carregar os grupos de produto."
        />
      ) : (
        <Faixa faixaRef={ref} className="gap-6 px-1 pb-2 pt-[22px] [scroll-snap-type:x_mandatory]">
          {categorias.map((c) => {
            const Icon = iconeDe(c.nome);
            return (
              <Link
                key={c.codigo}
                href={`/busca?grupo=${c.codigo}`}
                className="group flex min-w-[94px] shrink-0 snap-start flex-col items-center gap-2.5 text-ink transition-transform duration-[180ms] hover:-translate-y-[3px]"
              >
                <span className="flex h-[86px] w-[86px] items-center justify-center rounded-pill border border-line bg-card text-[#2A2F37] shadow-[0_1px_2px_rgba(23,26,30,.04)] transition-all duration-[180ms] group-hover:border-accent group-hover:text-accent group-hover:shadow-[0_10px_22px_rgba(23,26,30,.1)]">
                  <Icon size={32} />
                </span>
                <span className="text-center text-[13px] font-bold leading-tight">
                  {tituloCategoria(c.nome)}
                </span>
              </Link>
            );
          })}
        </Faixa>
      )}
    </section>
  );
}
