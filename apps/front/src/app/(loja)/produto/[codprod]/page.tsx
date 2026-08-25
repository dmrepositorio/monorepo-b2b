import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CaretRight } from '@phosphor-icons/react/dist/ssr';
import { Abas } from './abas';
import { CardCompra } from './card-compra';
import { Dimensoes } from './dimensoes';
import { carregarProduto } from './carregar';
import { Estoque } from './estoque';
import { Galeria } from './galeria';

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
  const data = await carregarProduto(codprod);
  if (!data) notFound();

  const { produto, sessao } = data;
  const logado = !!sessao;

  // Sem sessão o preço não pode existir no payload RSC — <Price> some no
  // client, mas o número ainda viajaria no HTML.
  const { preco, ...semPreco } = produto;
  const produtoCliente = logado ? produto : semPreco;

  const filialSessao = sessao
    ? produto.estoque_por_local.find((l) => l.codemp === sessao.empresa.codemp)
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

      <div className="grid gap-6 loja:grid-cols-[1.02fr_0.98fr] loja:gap-8">
        <Galeria
          imagens={produto.imagens}
          capa={produto.imagem}
          alt={nome}
          marca={produto.marca}
        />
        <div className="space-y-4">
          <CardCompra
            produto={produtoCliente}
            logado={logado}
            preco={logado ? preco : undefined}
            estoqueFilial={estoqueFilial}
          />
          <Dimensoes
            dimensoes={produto.dimensoes}
            unidade={produto.unidade}
            agrupamentoMinimo={produto.agrupamento_minimo}
          />
        </div>
      </div>

      <Abas
        caracteristicas={produto.caracteristicas}
        complemento={produto.complemento}
        ncm={produto.ncm}
        grupo={produto.grupo?.descricao ?? null}
        unidade={produto.unidade}
      />

      <Estoque locais={produto.estoque_por_local} />
    </main>
  );
}
