'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api/client';
import type { Produto } from '@/lib/api/types';
import { useSession } from '@/features/auth/session-provider';
import { ProductImage } from './ProductImage';
import { Price } from '@/components/ui/Price';
import { AdicionarAoPedido } from './AdicionarAoPedido';
import { resolverEstoqueSimilar } from './estoque-similar';

export function SimilaresStrip({
  codprod,
  iniciais = [],
}: {
  codprod: number;
  iniciais?: Produto[];
}) {
  const { logado, sessao, carregarSessaoDetalhe } = useSession();
  const [produtos, setProdutos] = useState<Produto[]>(iniciais);
  const [carregando, setCarregando] = useState(iniciais.length === 0);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (iniciais.length > 0) {
      setProdutos(iniciais);
      setErro(null);
      setCarregando(false);
      return;
    }
    let cancel = false;
    setCarregando(true);
    setErro(null);

    async function carregar() {
      const qs = new URLSearchParams();
      if (logado) {
        const detalhe = await carregarSessaoDetalhe();
        if (detalhe.empresa.codemp) {
          qs.set('codemp', String(detalhe.empresa.codemp));
        }
        if (detalhe.customer?.codparc) {
          qs.set('codparc', String(detalhe.customer.codparc));
        }
      }
      const path = logado
        ? `/products/${codprod}/similares?${qs}`
        : `/public/products/${codprod}/similares`;
      const data = await apiClient<{ produtos: Produto[] }>(path);
      if (!cancel) setProdutos(data.produtos ?? []);
    }

    carregar()
      .catch((err) => {
        if (!cancel) {
          setErro(
            err instanceof Error && err.message
              ? err.message
              : 'Não foi possível carregar os similares.',
          );
        }
      })
      .finally(() => {
        if (!cancel) setCarregando(false);
      });

    return () => {
      cancel = true;
    };
  }, [codprod, iniciais, logado, sessao, carregarSessaoDetalhe]);

  if (carregando) {
    return <p className="px-3 pb-3 text-[12px] text-muted">Carregando similares…</p>;
  }
  if (erro) {
    return <p className="px-3 pb-3 text-[12px] font-semibold text-danger">{erro}</p>;
  }
  if (produtos.length === 0) {
    return (
      <p className="px-3 pb-3 text-[12px] text-muted">
        Nenhum similar neste grupo.
      </p>
    );
  }

  return (
    <div className="flex gap-3 overflow-x-auto px-3 pb-3">
      {produtos.map((p) => (
        <SimilarCard key={p.codprod} produto={p} />
      ))}
    </div>
  );
}

function SimilarCard({ produto }: { produto: Produto }) {
  const { logado } = useSession();
  const estoque = resolverEstoqueSimilar({
    logado,
    disponivel: produto.disponivel,
    unidade: produto.unidade,
  });

  return (
    <article className="flex w-[148px] shrink-0 flex-col rounded-[12px] border border-line bg-white p-2">
      <Link href={`/produto/${produto.codprod}`} className="block">
        <ProductImage
          src={produto.imagem}
          alt={produto.descrprod ?? `Produto ${produto.codprod}`}
          size="row"
          className="h-[88px] w-full rounded-[8px]"
        />
        <p className="mt-1 truncate text-[11px] font-extrabold text-accent">
          {produto.codprod}
          {produto.marca ? (
            <span className="font-semibold text-muted"> · {produto.marca}</span>
          ) : null}
        </p>
        <p className="line-clamp-2 min-h-[32px] text-[11px] leading-snug text-ink">
          {produto.descrprod ?? '—'}
        </p>
        {logado ? (
          <Price
            value={produto.preco}
            original={produto.preco_original}
            className="text-[13px]"
          />
        ) : (
          <p className="text-[11px] text-muted">Entrar para ver preço</p>
        )}
        {estoque.estado === 'disponivel' ? (
          <p
            className="mt-1 truncate text-[11px] font-semibold tabular-nums text-success"
            title={estoque.texto}
          >
            {estoque.texto}
          </p>
        ) : estoque.estado === 'indisponivel' ? (
          <p className="mt-1">
            <span className="inline-flex max-w-full items-center truncate rounded-control bg-danger-soft px-1.5 py-0.5 text-[10.5px] font-bold text-danger">
              {estoque.texto}
            </span>
          </p>
        ) : estoque.estado === 'sob_consulta' ? (
          <p className="mt-1 truncate text-[11px] text-muted">
            {estoque.texto}
          </p>
        ) : null}
      </Link>
      <div className="mt-auto pt-2">
        <AdicionarAoPedido produto={produto} empilhado />
      </div>
    </article>
  );
}
