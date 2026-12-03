'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import { List, Sidebar, SquaresFour } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import type { ListaProdutos, Produto } from '@/lib/api/types';
import { produtoVitrineOk } from '@/lib/api/produto-vitrine';
import { EmptyState } from '@/components/ui/EmptyState';
import { ProductRow } from '@/components/product/ProductRow';
import { ProductCard } from '@/components/product/ProductCard';
import { FiltrosBusca, filtrosAtivos, hrefBusca, type OrdemBusca } from './query';
import { ordenarProdutos } from './ordenar';

/** Preço e saldo no objeto client vazam mesmo com <Price> nulo. */
function semPrecoPublico(p: Produto): Produto {
  const { preco, preco_original, codtab, disponivel, ...resto } = p;
  void preco;
  void preco_original;
  void codtab;
  void disponivel;
  return {
    ...resto,
    unidades: resto.unidades?.map((u) => {
      const {
        preco: precoU,
        preco_original: precoOriginalU,
        disponivel: disponivelU,
        ...restoU
      } = u;
      void precoU;
      void precoOriginalU;
      void disponivelU;
      return restoU;
    }),
  };
}

type Vista = 'lista' | 'cards';

type Props = {
  iniciais: Produto[];
  proximoInicial: number | null;
  caminhoBase: string | null;
  filtros: FiltrosBusca;
  erro: string | null;
  aviso: string | null;
  titulo: string;
  logado: boolean;
  filtrosRecolhidos: boolean;
  onMostrarFiltros: () => void;
};

export function Resultados({
  iniciais,
  proximoInicial,
  caminhoBase,
  filtros,
  erro,
  aviso,
  titulo,
  logado,
  filtrosRecolhidos,
  onMostrarFiltros,
}: Props) {
  const router = useRouter();
  const [produtos, setProdutos] = useState(() => afinar(iniciais));
  const [proximo, setProximo] = useState(proximoInicial);
  const [carregando, setCarregando] = useState(false);
  const [erroMais, setErroMais] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista>('lista');

  function afinar(lista: Produto[]) {
    let out = ordenarProdutos(lista, filtros.ordem, logado);
    if (logado && filtros.soEstoque) {
      out = out.filter(
        (p) =>
          typeof p.disponivel !== 'number' ||
          !Number.isFinite(p.disponivel) ||
          p.disponivel > 0,
      );
    }
    if (logado && filtros.precoMin) {
      const min = Number(filtros.precoMin);
      if (Number.isFinite(min)) out = out.filter((p) => (p.preco ?? 0) >= min);
    }
    if (logado && filtros.precoMax) {
      const max = Number(filtros.precoMax);
      if (Number.isFinite(max)) out = out.filter((p) => (p.preco ?? Infinity) <= max);
    }
    return out;
  }

  function irOrdem(ordem: OrdemBusca) {
    router.push(hrefBusca({ ...filtros, ordem }));
  }

  async function carregarMais() {
    if (!caminhoBase || proximo == null || carregando) return;
    setCarregando(true);
    setErroMais(null);
    try {
      const sep = caminhoBase.includes('?') ? '&' : '?';
      const lista = await apiClient<ListaProdutos>(
        `${caminhoBase}${sep}depois_de=${proximo}`,
      );
      const pagina = (!logado
        ? lista.produtos.map(semPrecoPublico)
        : lista.produtos
      ).filter(produtoVitrineOk);
      setProdutos((atual) => {
        const vistos = new Set(atual.map((p) => p.codprod));
        return afinar(
          [...atual, ...pagina.filter((p) => !vistos.has(p.codprod))],
        );
      });
      setProximo(lista.proximo);
    } catch {
      setErroMais('Não deu para carregar mais agora.');
    } finally {
      setCarregando(false);
    }
  }

  return (
    <section className="min-w-0 flex-1 rounded-card border border-line bg-card shadow-card">
      <header className="flex flex-col gap-3 border-b border-line-soft px-4 py-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[18px] font-extrabold text-ink">{titulo}</h1>
            <p className="mt-0.5 text-[12.5px] text-muted">
              {produtos.length === 0
                ? 'Nenhum produto nesta página'
                : `${produtos.length} produto${produtos.length === 1 ? '' : 's'} nesta página`}
            </p>
          </div>
          {filtrosAtivos(filtros) ? (
            <Link
              href={hrefBusca({
                ...filtros,
                q: '',
                marca: '',
                grupo: '',
                placa: '',
                montadora: '',
                veiculo: '',
                soEstoque: false,
                precoMin: '',
                precoMax: '',
              })}
              className="text-[12.5px] font-semibold text-accent hover:text-accent-ink"
            >
              Limpar filtros
            </Link>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {filtrosRecolhidos ? (
              <button
                type="button"
                onClick={onMostrarFiltros}
                className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-line px-3 text-[13px] font-semibold text-ink hover:bg-warm-2"
              >
                <Sidebar size={16} />
                Filtros
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Ordenar"
              value={filtros.ordem}
              onChange={(e) => irOrdem(e.target.value as OrdemBusca)}
              className="h-9 w-[168px] rounded-[8px] border border-line bg-white px-2 text-[13px] text-ink outline-none"
            >
              <option value="relevancia">Relevância</option>
              <option value="nome_asc">Nome A–Z</option>
              <option value="nome_desc">Nome Z–A</option>
              {logado ? (
                <>
                  <option value="preco_asc">Menor preço</option>
                  <option value="preco_desc">Maior preço</option>
                  <option value="estoque_desc">Mais estoque</option>
                </>
              ) : null}
            </select>
            <div className="flex overflow-hidden rounded-[8px] border border-line">
              <button
                type="button"
                aria-label="Vista em cards"
                onClick={() => setVista('cards')}
                className={`flex h-8 w-9 items-center justify-center ${
                  vista === 'cards' ? 'bg-warm-2 text-ink' : 'text-muted hover:bg-warm-1'
                }`}
              >
                <SquaresFour size={16} />
              </button>
              <button
                type="button"
                aria-label="Vista em lista"
                onClick={() => setVista('lista')}
                className={`flex h-8 w-9 items-center justify-center ${
                  vista === 'lista' ? 'bg-warm-2 text-ink' : 'text-muted hover:bg-warm-1'
                }`}
              >
                <List size={16} />
              </button>
            </div>
          </div>
        </div>
      </header>

      {aviso ? (
        <p className="border-b border-warn-line bg-warn-bg px-4 py-2 text-[13px] text-warn">
          {aviso}
        </p>
      ) : null}

      {vista === 'lista' ? (
        <div className="hidden border-b border-line-soft px-3 py-2 font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted-2 loja:block">
          Unidade · desconto · qtd · preço · estoque · similares
        </div>
      ) : null}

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
      ) : vista === 'cards' ? (
        <div className="grid grid-cols-1 gap-6 p-4 sm:grid-cols-2">
          {produtos.map((p, i) => (
            <motion.div
              key={p.codprod}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, delay: Math.min(i, 8) * 0.04 }}
            >
              <ProductCard produto={p} />
            </motion.div>
          ))}
        </div>
      ) : (
        <ul>
          {produtos.map((p, i) => (
            <motion.li
              key={p.codprod}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.2, delay: Math.min(i, 8) * 0.03 }}
            >
              <ProductRow produto={p} />
            </motion.li>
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
