import type { Metadata } from 'next';
import { carregarMarca } from '@/lib/api/marca';
import Link from 'next/link';
import { apiServer } from '@/lib/api/server';
import type { ListaProdutos, Produto, UsuarioSessao } from '@/lib/api/types';
import { produtoVitrineOk } from '@/lib/api/produto-vitrine';
import { getSession } from '@/features/auth/session';
import { exigirCatalogo } from '@/features/auth/exigir-catalogo';
import { ProductCard } from '@/components/product/ProductCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { BannerCampanha } from '../_home/banner-campanha';
import { BannerRevisao } from '../_home/banner-revisao';

export const dynamic = 'force-dynamic';

const META = 200;
const TIMEOUT_MS = 20_000;

export async function generateMetadata(): Promise<Metadata> {
  const { nome } = await carregarMarca();
  return {
    title: 'Ofertas',
    description: `Produtos em promoção na ${nome}. Logado, o preço da promoção do seu CNPJ.`,
  };
}

async function carregarOfertas(sessao: UsuarioSessao | null): Promise<Produto[]> {
  const logado = Number(sessao?.empresa?.codemp) > 0;
  const saida: Produto[] = [];
  let cursor: number | null = null;

  for (let pagina = 0; pagina < 6 && saida.length < META; pagina++) {
    const qs = new URLSearchParams({ limit: String(META), promocao: 'true' });
    if (logado && sessao) {
      qs.set('codemp', String(sessao.empresa.codemp));
      if (sessao.customer?.codparc) qs.set('codparc', String(sessao.customer.codparc));
    }
    if (cursor) qs.set('depois_de', String(cursor));

    const path = logado ? `/products?${qs}` : `/public/products?${qs}`;
    let data: ListaProdutos;
    try {
      data = await apiServer<ListaProdutos>(path, { timeoutMs: TIMEOUT_MS });
    } catch {
      break;
    }

    for (const produto of data.produtos) {
      if (!produtoVitrineOk(produto)) continue;
      if (saida.some((p) => p.codprod === produto.codprod)) continue;
      if (!logado) {
        const { preco, codtab, ...resto } = produto;
        void preco;
        void codtab;
        saida.push(resto);
      } else {
        saida.push(produto);
      }
      if (saida.length >= META) break;
    }

    if (!data.proximo) break;
    cursor = data.proximo;
  }

  return saida;
}

function Secao({
  id,
  titulo,
  texto,
  produtos,
}: {
  id: string;
  titulo: string;
  texto: string;
  produtos: Produto[];
}) {
  if (produtos.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <div className="mb-5 flex items-end justify-between gap-4">
        <div>
          <h2 id={id} className="text-[22px] font-extrabold tracking-tight text-ink">
            {titulo}
          </h2>
          <p className="mt-1 text-[13px] text-muted">{texto}</p>
        </div>
        <Link
          href="/busca"
          className="shrink-0 text-[13px] font-semibold text-accent transition hover:text-accent-ink"
        >
          Ver catálogo
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-x-12 gap-y-8 sm:grid-cols-2 loja:grid-cols-3">
        {produtos.map((produto) => (
          <ProductCard key={produto.codprod} produto={produto} />
        ))}
      </div>
    </section>
  );
}

export default async function CampanhasPage() {
  const sessao = await getSession();
  await exigirCatalogo(sessao, '/campanhas');
  const [ofertas, { textos, propria }] = await Promise.all([carregarOfertas(sessao), carregarMarca()]);
  const destaques = ofertas.slice(0, 12);
  const linha = ofertas.slice(12, 48);
  const grade = ofertas.slice(48);

  return (
    <main className="bg-white">
      <BannerCampanha textos={textos} foto={!propria} />
      <div className="container-b2b space-y-12 py-10 loja:space-y-14 loja:py-12">
        <header>
          <p className="text-[12px] font-extrabold uppercase tracking-[.14em] text-accent">
            Ofertas
          </p>
          <h1 className="mt-2 text-[28px] font-extrabold tracking-tight text-ink">
            {ofertas.length} produtos em promoção
          </h1>
          <p className="mt-2 max-w-[62ch] text-[14px] leading-relaxed text-ink-2">
            Promoções vigentes no ERP. Logado, você vê o preço da promoção do seu
            CNPJ com o de tabela riscado. Sem sessão, a vitrine não mostra preço.
          </p>
        </header>
        {ofertas.length === 0 ? (
          <EmptyState
            title="Nenhuma oferta agora"
            description="Nenhum produto em promoção agora, ou o catálogo não respondeu. Tente de novo em instantes."
          />
        ) : (
          <>
            <Secao
              id="ofertas-destaque"
              titulo="Destaques"
              texto="Primeira leva das promoções, na ordem do catálogo."
              produtos={destaques}
            />
            {propria ? null : <BannerRevisao />}
            <Secao
              id="ofertas-linha"
              titulo="Mais ofertas"
              texto="Outro recorte das promoções vigentes."
              produtos={linha}
            />
            <Secao
              id="ofertas-grade"
              titulo="Grade"
              texto="O restante até o teto de 200."
              produtos={grade}
            />
          </>
        )}
      </div>
    </main>
  );
}
