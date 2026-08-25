'use client';

import { useState } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api/client';
import type { ListaProdutos, Produto } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { ProductRow } from '@/components/product/ProductRow';
import { FiltrosBusca, filtrosAtivos, hrefBusca } from './query';

/** Preço no objeto client vaza mesmo com <Price> nulo. */
function semPrecoPublico(p: Produto): Produto {
  const { preco, codtab, ...resto } = p;
  void preco;
  void codtab;
  return resto;
}

type Props = {
  iniciais: Produto[];
  proximoInicial: number | null;
  caminhoBase: string | null;
  filtros: FiltrosBusca;
  erro: string | null;
  aviso: string | null;
  titulo: string;
};

export function Resultados({
  iniciais,
  proximoInicial,
  caminhoBase,
  filtros,
  erro,
  aviso,
  titulo,
}: Props) {
  const [produtos, setProdutos] = useState(iniciais);
  const [proximo, setProximo] = useState(proximoInicial);
  const [carregando, setCarregando] = useState(false);
  const [erroMais, setErroMais] = useState<string | null>(null);

  async function carregarMais() {
    if (!caminhoBase || proximo == null || carregando) return;
    setCarregando(true);
    setErroMais(null);
    try {
      const sep = caminhoBase.includes('?') ? '&' : '?';
      const lista = await apiClient<ListaProdutos>(
        `${caminhoBase}${sep}depois_de=${proximo}`,
      );
      const pagina = caminhoBase.startsWith('/public/')
        ? lista.produtos.map(semPrecoPublico)
        : lista.produtos;
      setProdutos((atual) => {
        const vistos = new Set(atual.map((p) => p.codprod));
        return [...atual, ...pagina.filter((p) => !vistos.has(p.codprod))];
      });
      setProximo(lista.proximo);
    } catch {
      setErroMais('Não deu para carregar mais agora.');
    } finally {
      setCarregando(false);
    }
  }

  return (
    <section className="min-w-0 rounded-card border border-line bg-card shadow-card">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line-soft px-4 py-3">
        <div>
          <h1 className="text-[18px] font-extrabold text-ink">{titulo}</h1>
          <p className="mt-0.5 text-[12.5px] text-muted">
            {produtos.length === 0
              ? 'Nenhum produto nesta página'
              : `${produtos.length} produto${produtos.length === 1 ? '' : 's'} nesta página`}
            {/* Sem total: a API pagina por cursor (`proximo`), não por página. */}
          </p>
        </div>
        {filtrosAtivos(filtros) ? (
          <Link
            href={hrefBusca({ q: '', marca: '', grupo: '', placa: '' })}
            className="text-[12.5px] font-semibold text-accent hover:text-accent-ink"
          >
            Limpar filtros
          </Link>
        ) : null}
      </header>

      {aviso ? (
        <p className="border-b border-warn-line bg-warn-bg px-4 py-2 text-[13px] text-warn">
          {aviso}
        </p>
      ) : null}

      <div
        className="hidden border-b border-line-soft px-3 py-2 font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted-2 loja:grid loja:grid-cols-[60px_1.7fr_.8fr_.6fr_1.15fr_128px_48px] loja:items-center loja:gap-3"
      >
        {/* Coluna de favorito omitida: não há endpoint. ProductRow já nasce sem ela. */}
        <span />
        <span>Produto</span>
        <span>Referência</span>
        <span>Estoque</span>
        <span>Preço</span>
        <span>Qtd</span>
        <span />
      </div>

      {erro ? (
        <EmptyState title="Não foi possível buscar" description={erro} />
      ) : produtos.length === 0 ? (
        <EmptyState
          title="Nenhum produto encontrado"
          description={
            filtros.q && filtros.q.length < 2
              ? 'Busque por ao menos 2 caracteres.'
              : 'Tente outra palavra, marca ou segmento.'
          }
          action={
            filtrosAtivos(filtros) ? (
              <Link
                href="/busca"
                className="inline-flex h-control-sm items-center rounded-control bg-accent px-4 text-[13px] font-bold text-white shadow-accent-sm hover:bg-accent-hover"
              >
                Limpar filtros
              </Link>
            ) : null
          }
        />
      ) : (
        <ul>
          {produtos.map((p) => (
            <li key={p.codprod}>
              <ProductRow produto={p} />
            </li>
          ))}
        </ul>
      )}

      {proximo != null && caminhoBase ? (
        <div className="flex flex-col items-center gap-2 border-t border-line-soft px-4 py-4">
          <button
            type="button"
            onClick={carregarMais}
            disabled={carregando}
            className="inline-flex h-control items-center rounded-control bg-accent px-6 text-[13.5px] font-extrabold text-white shadow-accent-sm transition hover:bg-accent-hover disabled:opacity-60"
          >
            {carregando ? 'Carregando…' : 'Carregar mais'}
          </button>
          {erroMais ? (
            <p className="text-[12.5px] text-danger">{erroMais}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
