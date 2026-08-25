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
      <div className="mb-5 flex items-end justify-between gap-4">
        <h2
          id="home-categorias"
          className="text-[24px] font-extrabold tracking-tight text-ink"
        >
          Categorias
        </h2>
        {categorias.length > 0 ? <BotoesFaixa ir={ir} /> : null}
      </div>

      {categorias.length === 0 ? (
        <EmptyState
          title="Categorias indisponíveis"
          description="Não foi possível carregar os grupos de produto."
        />
      ) : (
        <Faixa faixaRef={ref} className="gap-4 pt-1">
          {categorias.map((c) => {
            const Icon = iconeDe(c.nome);
            return (
              <Link
                key={c.codigo}
                href={`/busca?grupo=${c.codigo}`}
                className="flex w-[100px] shrink-0 snap-start flex-col items-center gap-2.5"
              >
                <span className="flex size-[86px] items-center justify-center rounded-full bg-warm-2 text-ink-2 transition hover:bg-accent-soft hover:text-accent">
                  <Icon size={32} />
                </span>
                <span className="line-clamp-2 text-center text-[12px] font-bold leading-tight text-ink-2">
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
