'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Trash } from '@phosphor-icons/react';
import type { CartItem } from '@/features/cart/cart-provider';
import { CampoPrecoAjustado, ajustavel } from '@/features/cart/preco-ajustado';
import type { Negociacao } from '@/lib/api/types';
import { ProductImage } from '@/components/product/ProductImage';
import { SeletorUnidade } from '@/components/product/SeletorUnidade';
import { QtyStepper } from '@/components/ui/QtyStepper';
import { Price } from '@/components/ui/Price';
import { EmptyState } from '@/components/ui/EmptyState';

export function EtapaItens({
  itens,
  filial,
  onQty,
  onUnidade,
  onRemove,
  negociacao,
  onPreco,
}: {
  itens: CartItem[];
  filial: string | null;
  onQty: (codprod: number, quantidade: number) => void;
  onUnidade: (codprod: number, codvol: string) => void;
  onRemove: (codprod: number) => void;
  /** Referência do preço ajustado; nula = ainda sem negociação. */
  negociacao?: Negociacao | null;
  /** Só o vendedor ajusta preço: sem isto, a coluna fica só leitura. */
  onPreco?: (codprod: number, preco: number | null) => void;
}) {
  const [busca, setBusca] = useState('');
  const filtrados = itens.filter((it) => {
    const t = busca.trim().toLowerCase();
    if (!t) return true;
    return (
      String(it.codprod).includes(t) ||
      (it.descrprod ?? '').toLowerCase().includes(t) ||
      (it.referencia ?? '').toLowerCase().includes(t)
    );
  });

  return (
    <section className="overflow-hidden rounded-card border border-line bg-card shadow-card">
      <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
        <h2 className="text-[15px] font-extrabold text-ink">Itens do pedido</h2>
        {filial ? (
          <p className="text-right text-[12px] text-muted">
            Filial de faturamento
            <span className="mt-0.5 block font-semibold text-ink-2">
              {filial}
            </span>
          </p>
        ) : null}
      </header>

      {itens.length === 0 ? (
        <EmptyState
          title="Seu carrinho está vazio"
          description="Busque o produto e toque em Comprar. O carrinho fica neste aparelho até o envio."
          action={
            <Link
              href="/busca"
              className="inline-flex h-control-sm items-center rounded-control bg-accent px-4 text-[13px] font-extrabold text-white shadow-accent-sm hover:bg-accent-hover"
            >
              Buscar produtos
            </Link>
          }
        />
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[720px]">
            <div className="grid grid-cols-[76px_1.8fr_.8fr_132px_.8fr_44px] border-b border-line text-[11px] font-extrabold uppercase tracking-[0.06em] text-muted">
              <div className="px-4 py-3">Imagem</div>
              <div className="px-2 py-3">Produto</div>
              <div className="px-2 py-3">Preço unit.</div>
              <div className="px-2 py-3">Quantidade</div>
              <div className="px-2 py-3">Total</div>
              <div className="px-2 py-3">
                <span className="sr-only">Remover</span>
              </div>
            </div>
            <div className="border-b border-line px-4 py-3">
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar item no carrinho"
                className="h-10 w-full rounded-[10px] border border-line px-3 text-[13px] outline-none"
              />
            </div>
            {filtrados.map((it) => (
              <div
                key={it.codprod}
                className="grid grid-cols-[76px_1.8fr_.8fr_132px_.8fr_44px] items-center border-b border-line-soft last:border-0"
              >
                <div className="px-4 py-3">
                  <ProductImage
                    src={it.imagem}
                    alt={it.descrprod ?? `Produto ${it.codprod}`}
                    size="cart"
                    className="rounded-[10px]"
                  />
                </div>
                <div className="px-2 py-3">
                  <Link
                    href={`/produto/${it.codprod}`}
                    className="text-[14px] font-bold leading-snug text-ink hover:text-accent"
                  >
                    {it.descrprod ?? `Produto ${it.codprod}`}
                  </Link>
                  <p className="mt-1 font-mono text-[11px] text-muted-2">
                    {it.codprod}
                    {it.referencia ? ` · ${it.referencia}` : ''}
                    {it.marca ? ` · ${it.marca}` : ''}
                  </p>
                  <SeletorUnidade
                    unidades={it.unidades}
                    valor={it.unidade}
                    onChange={(codvol) => onUnidade(it.codprod, codvol)}
                    className="mt-1.5"
                  />
                </div>
                <div className="px-2 py-3">
                  <Price
                    value={it.preco}
                    original={it.preco_original}
                    suffix={`/${it.unidade?.trim() || 'un'}`}
                    className="text-[14px]"
                  />
                  {onPreco ? (
                    <CampoPrecoAjustado
                      item={it}
                      negociacao={negociacao ?? null}
                      onChange={(preco) => onPreco(it.codprod, preco)}
                      className="mt-1.5"
                    />
                  ) : null}
                </div>
                <div className="px-2 py-3">
                  <QtyStepper
                    size="row"
                    allowZero
                    editavel
                    value={it.quantidade}
                    agrupamentoMinimo={it.agrupamento_minimo}
                    onChange={(qty) =>
                      qty <= 0 ? onRemove(it.codprod) : onQty(it.codprod, qty)
                    }
                  />
                  {it.unidade ? (
                    <p className="mt-1 text-[11px] font-bold text-muted">
                      {it.quantidade.toLocaleString('pt-BR')} {it.unidade}
                    </p>
                  ) : null}
                </div>
                <div className="px-2 py-3">
                  <Price
                    value={
                      it.preco == null
                        ? null
                        : ((onPreco && ajustavel(it) ? it.preco_ajustado : null) ?? it.preco) *
                          it.quantidade
                    }
                    className="text-[15px] font-extrabold text-success"
                  />
                </div>
                <div className="px-2 py-3">
                  <button
                    type="button"
                    aria-label={`Remover ${it.descrprod ?? it.codprod}`}
                    onClick={() => onRemove(it.codprod)}
                    className="flex size-[34px] items-center justify-center rounded-[10px] text-muted transition hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash size={16} weight="bold" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
