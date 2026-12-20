'use client';

import { useState } from 'react';
import { useMarca } from '@/features/marca/marca-provider';
import { useRouter } from 'next/navigation';
import {
  ArrowCounterClockwise,
  LockKey,
  ShieldCheck,
  Truck,
} from '@phosphor-icons/react';
import { minimo } from '@/lib/api/qty';
import type { Produto } from '@/lib/api/types';
import { produtoNaUnidade, unidadeDe } from '@/lib/api/unidades';
import { useAdicionarAoCarrinho } from '@/features/cart/use-adicionar';
import { useCart } from '@/features/cart/cart-provider';
import { Price } from '@/components/ui/Price';
import { QtyStepper } from '@/components/ui/QtyStepper';
import { SeletorUnidade } from '@/components/product/SeletorUnidade';

export function CardCompra({
  produto: produtoBase,
  logado,
  preco,
  precoOriginal,
  estoqueFilial,
  complemento,
}: {
  produto: Produto;
  logado: boolean;
  preco?: number | null;
  precoOriginal?: number | null;
  estoqueFilial: string | null;
  complemento?: string | null;
}) {
  const router = useRouter();
  const { adicionar, adicionado } = useAdicionarAoCarrinho();
  const { qtyOf, itens } = useCart();
  // Unidade de venda escolhida; preço, saldo e passo passam a ser os dela.
  const [codvol, setCodvol] = useState<string | null>(null);
  const produto = produtoNaUnidade(produtoBase, codvol);
  const escolhida = unidadeDe(produtoBase.unidades, codvol);
  // Na alternativa o preço vem da unidade; na padrão, das props (como antes).
  const precoU = escolhida && !escolhida.padrao ? produto.preco : preco;
  const precoOriginalU = escolhida && !escolhida.padrao ? produto.preco_original : precoOriginal;
  const [qtyLocal, setQtyLocal] = useState(() => minimo(produto.agrupamento_minimo));
  // O seletor só escolhe a quantidade; quem põe no pedido é o botão.
  const qty = qtyLocal;
  const noPedido = qtyOf(produto.codprod);
  const unidadeNoPedido = itens.find((it) => it.codprod === produto.codprod)?.unidade;
  const unidade = produto.unidade?.trim() || 'un';

  function trocarUnidade(novo: string) {
    setCodvol(novo);
    setQtyLocal(minimo(produtoNaUnidade(produtoBase, novo).agrupamento_minimo));
  }
  const marca = produto.marca?.trim();
  const { nome: nomeLoja } = useMarca();
  const texto = complemento?.trim();

  async function comprar() {
    if (!logado) {
      await adicionar(produto, qty);
      return;
    }
    const ok = await adicionar(produto, qty);
    if (ok) router.push('/carrinho');
  }

  return (
    <section>
      <p className="text-[13px] font-semibold text-ink-2">
        {marca || nomeLoja}
      </p>
      <h1 className="mt-1 break-words text-[22px] font-extrabold leading-tight tracking-tight text-ink sm:text-[28px]">
        {produto.descrprod ?? `Produto ${produto.codprod}`}
      </h1>
      <p className="mt-2 text-[13px] text-muted">
        Cód. {produto.codprod}
        {produto.referencia ? ` · ${produto.referencia}` : null}
      </p>

      <div className="mt-4 min-h-[36px]">
        {logado && precoU != null ? (
          <Price
            value={precoU}
            original={precoOriginalU}
            suffix={`/${unidade}`}
            className="text-[28px]"
          />
        ) : (
          <span className="text-[16px] font-bold text-ink-2">
            Entrar para ver o preço da tabela
          </span>
        )}
      </div>

      {texto ? (
        <p className="mt-4 text-[13px] leading-relaxed text-ink-2">{texto}</p>
      ) : null}

      {logado &&
      typeof produto.disponivel === 'number' &&
      Number.isFinite(produto.disponivel) ? (
        <p className="mt-3 text-[13px] font-semibold text-success">
          {produto.disponivel.toLocaleString('pt-BR')} {unidade}
          {estoqueFilial ? (
            <span className="font-semibold text-muted"> · {estoqueFilial}</span>
          ) : null}
        </p>
      ) : (
        <p className="mt-3 text-[13px] font-semibold text-ink-2">
          Estoque sob consulta
        </p>
      )}

      <div className="mt-5">
        <SeletorUnidade
          unidades={produtoBase.unidades}
          valor={codvol}
          onChange={trocarUnidade}
          className="mb-3"
        />
        <QtyStepper
          size="pdp"
          value={qty}
          agrupamentoMinimo={produto.agrupamento_minimo}
          onChange={setQtyLocal}
        />
        {logado && noPedido > 0 ? (
          <p className="mt-2 text-[13px] font-extrabold text-success">
            Já no pedido: {noPedido} {unidadeNoPedido ?? unidade}
          </p>
        ) : null}
      </div>

      <button
        type="button"
        onClick={() =>
          adicionar(produto, qty)
        }
        className="mt-4 flex h-[44px] w-full items-center justify-center rounded-pill bg-accent text-[13px] font-bold text-white transition hover:brightness-[.94]"
      >
        {adicionado ? 'Adicionado' : logado ? 'Adicionar ao carrinho' : 'Entrar para comprar'}
      </button>
      <button
        type="button"
        onClick={comprar}
        className="mt-2.5 flex h-[44px] w-full items-center justify-center rounded-pill bg-ink text-[13px] font-bold text-white transition hover:brightness-[.94]"
      >
        {logado ? 'Comprar agora' : 'Entrar e comprar'}
      </button>
      <p className="mt-3 text-center text-[12px] text-muted">
        Entrega para oficina, frota e varejo
      </p>

      <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-3">
        <li className="flex items-center gap-2 text-[11px] text-muted">
          <LockKey size={16} />
          Preço na sua tabela
        </li>
        <li className="flex items-center gap-2 text-[11px] text-muted">
          <Truck size={16} />
          Entrega para o varejo
        </li>
        <li className="flex items-center gap-2 text-[11px] text-muted">
          <ArrowCounterClockwise size={16} />
          Troca ágil
        </li>
        <li className="flex items-center gap-2 text-[11px] text-muted">
          <ShieldCheck size={16} />
          Pedido PJ
        </li>
      </ul>
    </section>
  );
}
