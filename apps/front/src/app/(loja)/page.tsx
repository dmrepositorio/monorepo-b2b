import type { Metadata } from 'next';
import { carregarMarca } from '@/lib/api/marca';
import Link from 'next/link';
import { apiServer, SSR_VITRINE_TIMEOUT_MS } from '@/lib/api/server';
import type {
  ListaCategorias,
  ListaProdutos,
  Produto,
  UsuarioSessao,
} from '@/lib/api/types';
import { getSession } from '@/features/auth/session';
import { exigirCatalogo } from '@/features/auth/exigir-catalogo';
import { ProductCard } from '@/components/product/ProductCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { Suspense } from 'react';
import { SearchBar } from '@/components/layout/SearchBar';
import { bannersDoEspaco } from '@/lib/api/banners';
import { BannerCampanha } from './_home/banner-campanha';
import { CarrosselBanners } from './_home/carrossel-banners';
import { BannerRevisao } from './_home/banner-revisao';
import { BannerFaixa } from './_home/banner-faixa';
import { CarrosselCategorias } from './_home/carrossel-categorias';
import { CarrosselMarcas } from './_home/carrossel-marcas';
import { CarrosselProdutos } from './_home/carrossel-produtos';
import { Newsletter } from './_home/newsletter';
import { FaixaConfianca } from './_home/faixa-confianca';
import { soVitrine } from '@/lib/api/produto-vitrine';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { descricao } = await carregarMarca();
  return {
    title: 'Peças e acessórios para o varejo',
    description: descricao,
  };
}

async function carregarCategorias() {
  try {
    const data = await apiServer<ListaCategorias>('/product-groups', {
      timeoutMs: SSR_VITRINE_TIMEOUT_MS,
    });
    return data.categorias;
  } catch {
    return [];
  }
}

/**
 * Deslogado vai em `/public/products` de propósito: essa rota não traz
 * `preco`, então o valor não existe no HTML. Logado passa `codemp` (e
 * `codparc` quando houver) para cair na tabela do cliente.
 */
async function carregarProdutos(sessao: UsuarioSessao | null): Promise<Produto[]> {
  if (sessao && Number(sessao.empresa?.codemp) > 0) {
    try {
      const qs = new URLSearchParams({
        codemp: String(sessao.empresa.codemp),
        limit: '40',
      });
      if (sessao.customer?.codparc) {
        qs.set('codparc', String(sessao.customer.codparc));
      }
      const data = await apiServer<ListaProdutos>(`/products?${qs}`, {
        timeoutMs: SSR_VITRINE_TIMEOUT_MS,
      });
      return soVitrine(data.produtos, 18);
    } catch {
      // Token morto: cookie ainda existe, /products 401. Catálogo aberto segue.
    }
  }
  try {
    const data = await apiServer<ListaProdutos>('/public/products?limit=40', {
      timeoutMs: SSR_VITRINE_TIMEOUT_MS,
    });
    return soVitrine(data.produtos, 18).map((p) => {
      const { preco, codtab, ...resto } = p;
      void preco;
      void codtab;
      return resto;
    });
  } catch {
    return [];
  }
}

function Vitrine({
  id,
  titulo,
  produtos,
}: {
  id: string;
  titulo: string;
  produtos: Produto[];
}) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-5 flex items-end justify-between gap-4">
        <h2 id={id} className="text-[22px] font-extrabold tracking-tight text-ink">
          {titulo}
        </h2>
        <Link
          href="/busca"
          className="text-[13px] font-semibold text-accent transition hover:text-accent-ink"
        >
          Ver catálogo
        </Link>
      </div>
      {produtos.length === 0 ? (
        <EmptyState
          title="Nenhum produto por aqui"
          description="O catálogo não respondeu. Tente de novo em instantes."
        />
      ) : (
        <div className="grid grid-cols-1 gap-x-12 gap-y-8 sm:grid-cols-2 loja:grid-cols-3">
          {produtos.map((produto) => (
            <ProductCard key={produto.codprod} produto={produto} />
          ))}
        </div>
      )}
    </section>
  );
}

export default async function HomePage() {
  const sessao = await getSession();
  await exigirCatalogo(sessao);
  const [categorias, produtos, { textos, propria }, principal] = await Promise.all([
    carregarCategorias(),
    carregarProdutos(sessao),
    carregarMarca(),
    bannersDoEspaco('home_principal'),
  ]);
  const destaques = produtos.slice(0, 6);
  const revisao = produtos.slice(6);

  return (
    <main className="bg-white">
      {principal.banners.length ? (
        <>
          {/* O título da página, que sem banner é a chamada em texto. */}
          <h1 className="sr-only">{textos.slides[0]?.titulo ?? 'Loja'}</h1>
          <CarrosselBanners {...principal} />
        </>
      ) : (
        <BannerCampanha textos={textos} foto={!propria} />
      )}
      <Suspense fallback={<div className="h-[239px] bg-dark" />}>
        <SearchBar variant="home" />
      </Suspense>
      <div className="container-b2b space-y-12 pt-10 loja:space-y-14 loja:pt-12">
        <CarrosselCategorias categorias={categorias} iconesDeLinha={!propria} />
        <Vitrine
          id="home-produtos"
          titulo="Mais procurados"
          produtos={destaques.length ? destaques : produtos}
        />
      </div>
      <Suspense fallback={null}>
        <BannerFaixa />
      </Suspense>
      <div className="container-b2b mt-12 space-y-12 pb-10 loja:mt-14 loja:space-y-14 loja:pb-12">
        {revisao.length > 0 ? (
          <CarrosselProdutos
            id="home-revisao-pecas"
            titulo="Para a revisão"
            produtos={revisao}
          />
        ) : null}
        {/* Revisão automotiva com fotos da Social: só na instância dela. */}
        {propria ? null : <BannerRevisao />}
        <CarrosselMarcas />
        <FaixaConfianca itens={textos.faixa} />
      </div>
      <Newsletter texto={textos.newsletter} />
    </main>
  );
}
