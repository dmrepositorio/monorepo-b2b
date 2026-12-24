import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSession } from '@/features/auth/session';
import { exigirCatalogo } from '@/features/auth/exigir-catalogo';
import { CaretRight } from '@phosphor-icons/react/dist/ssr';
import { Abas } from './abas';
import { CardCompra } from './card-compra';
import { Dimensoes } from './dimensoes';
import { carregarProduto, carregarRelacionados } from './carregar';
import { Estoque } from './estoque';
import { FaqPdp } from './faq';
import { Galeria } from './galeria';
import { Porque } from './porque';
import { Relacionados } from './relacionados';
import { BloqueioConsulta } from './bloqueio-consulta';

type Props = { params: Promise<{ codprod: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { codprod } = await params;
  const data = await carregarProduto(codprod);
  if (!data) return { title: 'Produto' };

  const { produto } = data;
  const nome = produto.descrprod ?? `Produto ${produto.codprod}`;
  const descricao = [produto.marca, produto.referencia, nome]
    .filter(Boolean)
    .join(' — ');

  return {
    title: `${nome} · ${produto.codprod}`,
    description: descricao,
    openGraph: produto.imagem
      ? { images: [{ url: produto.imagem, alt: nome }] }
      : undefined,
  };
}

export default async function ProdutoPage({ params }: Props) {
  const { codprod } = await params;
  await exigirCatalogo(await getSession(), `/produto/${codprod}`);
  const data = await carregarProduto(codprod);
  if (!data) notFound();

  const { produto, sessao } = data;
  const logado = !!sessao;
  const relacionados = await carregarRelacionados(produto.codprod, sessao);

  const {
    preco,
    preco_original,
    codtab,
    caracteristicas,
    estoque_por_local,
    disponivel,
    ...publico
  } = produto;
  const produtoCliente = logado
    ? produto
    : {
        ...publico,
        // Preço e saldo por unidade também ficam de fora para quem não entrou.
        unidades: publico.unidades?.map((u) => {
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
  void codtab;
  void disponivel;

  const filialSessao = sessao
    ? produto.estoque_por_local?.find((l) => l.codemp === sessao.empresa.codemp)
    : null;
  const estoqueFilial =
    filialSessao?.empresa ??
    filialSessao?.local ??
    (sessao?.empresa.nomefantasia || sessao?.empresa.razaosocial || null);

  const nome = produto.descrprod ?? `Produto ${produto.codprod}`;

  return (
    <main className="container-b2b py-8 loja:py-10">
      <nav
        aria-label="Breadcrumb"
        className="mb-6 flex flex-wrap items-center gap-1 text-[13px] text-muted"
      >
        <Link href="/" className="font-semibold hover:text-accent">
          Início
        </Link>
        <CaretRight size={12} />
        {produto.grupo ? (
          <>
            <Link
              href={`/busca?codgrupoprod=${produto.grupo.codigo}`}
              className="font-semibold hover:text-accent"
            >
              {produto.grupo.descricao ?? 'Categoria'}
            </Link>
            <CaretRight size={12} />
          </>
        ) : null}
        <span className="max-w-[42ch] truncate font-semibold text-ink-2">
          {nome}
        </span>
      </nav>

      <div className="grid gap-8 loja:grid-cols-2 loja:gap-12">
        <Galeria
          imagens={produto.imagens}
          capa={produto.imagem}
          alt={nome}
          marca={produto.marca}
        />
        <div className="space-y-6">
          <CardCompra
            produto={produtoCliente}
            logado={logado}
            preco={logado ? preco : undefined}
            precoOriginal={logado ? preco_original : undefined}
            estoqueFilial={estoqueFilial}
            complemento={produto.complemento}
          />
          <Dimensoes
            dimensoes={produto.dimensoes}
            unidade={produto.unidade}
            agrupamentoMinimo={produto.agrupamento_minimo}
          />
        </div>
      </div>

      <Porque />

      <Abas
        caracteristicas={logado ? caracteristicas : null}
        complemento={produto.complemento}
        ncm={produto.ncm}
        grupo={produto.grupo?.descricao ?? null}
        unidade={produto.unidade}
        logado={logado}
        next={`/produto/${produto.codprod}`}
      />

      {logado ? (
        <Estoque locais={estoque_por_local ?? []} />
      ) : (
        <section className="mt-10">
          <h2 className="mb-4 text-[18px] font-extrabold tracking-tight text-ink">
            Estoque do produto
          </h2>
          <BloqueioConsulta
            titulo="Estoque sob consulta"
            texto="Saldo por filial só aparece na conta PJ."
            next={`/produto/${produto.codprod}`}
          />
        </section>
      )}
      <FaqPdp />
      <Relacionados produtos={relacionados} codprod={produto.codprod} />
    </main>
  );
}
