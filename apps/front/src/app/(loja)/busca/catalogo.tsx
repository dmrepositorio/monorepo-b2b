'use client';

import { useEffect, useState } from 'react';
import type { Categoria, Produto } from '@/lib/api/types';
import { Filtros } from './filtros';
import { Resultados } from './resultados';
import type { FiltrosBusca, MarcaFacet } from './query';

const COLLAPSE_KEY = 'b2b-busca-filtros-recolhidos';

type Props = {
  filtros: FiltrosBusca;
  marcas: MarcaFacet[];
  marcasOk: boolean;
  segmentos: Categoria[];
  iniciais: Produto[];
  proximoInicial: number | null;
  caminhoBase: string | null;
  erro: string | null;
  aviso: string | null;
  titulo: string;
  logado: boolean;
};

export function Catalogo({
  filtros,
  marcas,
  marcasOk,
  segmentos,
  iniciais,
  proximoInicial,
  caminhoBase,
  erro,
  aviso,
  titulo,
  logado,
}: Props) {
  const [recolhido, setRecolhido] = useState(false);

  useEffect(() => {
    try {
      const salvo = localStorage.getItem(COLLAPSE_KEY);
      if (salvo != null) {
        setRecolhido(salvo === 'true');
        return;
      }
      setRecolhido(window.innerWidth < 1150);
    } catch {
      setRecolhido(true);
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSE_KEY, String(recolhido));
    } catch {
      /* ignore */
    }
  }, [recolhido]);

  return (
    <div className="flex flex-col gap-3 loja:flex-row loja:items-start">
      {!recolhido ? (
        <Filtros
          key={`${filtros.q}|${filtros.marca}|${filtros.grupo}|${filtros.placa}|${filtros.montadora}|${filtros.veiculo}`}
          atual={filtros}
          marcas={marcas}
          marcasOk={marcasOk}
          segmentos={segmentos}
          logado={logado}
          onMinimize={() => setRecolhido(true)}
        />
      ) : null}
      <Resultados
        key={`${filtros.q}|${filtros.marca}|${filtros.grupo}|${filtros.placa}|${filtros.ordem}|${filtros.montadora}|${filtros.veiculo}|${logado}`}
        iniciais={iniciais}
        proximoInicial={proximoInicial}
        caminhoBase={caminhoBase}
        filtros={filtros}
        erro={erro}
        aviso={aviso}
        titulo={titulo}
        logado={logado}
        filtrosRecolhidos={recolhido}
        onMostrarFiltros={() => setRecolhido(false)}
      />
    </div>
  );
}
