'use client';

import { useEffect, useState } from 'react';
import { formatBRL } from '@/lib/api/money';
import type { Negociacao } from '@/lib/api/types';
import { cn } from '@/lib/cn';
import type { CartItem } from './cart-provider';

/**
 * Preço que o ERP cobra na negociação: o do catálogo é o de tabela, sem o
 * juro (414 na 343: 5,0584 → 5,2102). Sem negociação, o de tabela.
 */
export function precoDoErp(preco: number | null, negociacao: Negociacao | null): number | null {
  if (preco == null) return null;
  if (!negociacao) return preco;
  return Math.round(preco * (1 + negociacao.juro_no_preco / 100) * 10000) / 10000;
}

/** Produto em promoção (ou sem preço) não aceita ajuste: a API recusa. */
export function ajustavel(item: CartItem): boolean {
  return item.preco != null && item.preco_original == null;
}

/**
 * Total estimado do pedido quando há aumento de preço e ele passa do teto da
 * negociação; nulo quando não passa. A API recusa de qualquer jeito — aqui é
 * só para avisar antes.
 */
export function acimaDoMaximo(itens: CartItem[], negociacao: Negociacao | null): number | null {
  if (!negociacao?.valor_maximo) return null;
  let aumentou = false;
  let total = 0;
  for (const it of itens) {
    const erp = precoDoErp(it.preco, negociacao) ?? 0;
    const preco = (ajustavel(it) ? it.preco_ajustado : null) ?? erp;
    if (preco > erp + 0.005) aumentou = true;
    total += preco * it.quantidade;
  }
  return aumentou && total > negociacao.valor_maximo ? total : null;
}

/** Preço com até 4 casas, como o ERP grava. */
function reais(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 4,
  });
}

function texto(valor: number | null | undefined): string {
  return valor == null
    ? ''
    : valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

/** Aceita "5,21", "1.234,56" e "5.21". */
function lerPreco(t: string): number {
  return t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
}

/**
 * Preço unitário combinado pelo vendedor na linha do pedido. Vazio = o do
 * ERP. Mostra a referência (preço do ERP na unidade e negociação escolhidas)
 * e o efeito: acima vira excedente (comissão), abaixo vira desconto — passando
 * do limite da negociação, o pedido sobe e o ERP pede liberação.
 */
export function CampoPrecoAjustado({
  item,
  negociacao,
  onChange,
  className,
}: {
  item: CartItem;
  /** Nula enquanto o vendedor não escolheu: a referência é a tabela. */
  negociacao: Negociacao | null;
  onChange: (preco: number | null) => void;
  className?: string;
}) {
  const [valor, setValor] = useState(texto(item.preco_ajustado));
  useEffect(() => setValor(texto(item.preco_ajustado)), [item.preco_ajustado]);

  if (item.preco == null) return null;

  const travado = !ajustavel(item);
  const erp = precoDoErp(item.preco, negociacao) ?? item.preco;
  const un = item.unidade?.trim() || 'un';
  const ajustado = travado ? null : (item.preco_ajustado ?? null);

  // Só no blur/Enter: no meio da digitação ("5,") o número ainda não é o dele.
  function aplicar() {
    const t = valor.trim();
    if (!t) {
      if (item.preco_ajustado != null) onChange(null);
      return;
    }
    const n = lerPreco(t);
    if (!Number.isFinite(n) || n < 0.01) {
      setValor(texto(item.preco_ajustado));
      return;
    }
    const preco = Math.round(n * 10000) / 10000;
    if (preco !== item.preco_ajustado) onChange(preco);
    setValor(texto(preco));
  }

  let efeito: React.ReactNode = null;
  if (ajustado != null && ajustado > erp + 0.005) {
    efeito = (
      <span className="font-semibold text-success">
        Excedente {formatBRL((ajustado - erp) * item.quantidade)}
      </span>
    );
  } else if (ajustado != null && ajustado < erp - 0.005) {
    // Truncado em 2 casas, como a API compara com o limite.
    const desconto = Math.trunc((1 - ajustado / erp) * 10000) / 100;
    const passa = negociacao != null && desconto > negociacao.desconto_maximo;
    efeito = (
      <span className={cn('font-semibold', passa ? 'text-warn' : 'text-ink-2')}>
        Desconto {desconto.toLocaleString('pt-BR')}%
        {passa
          ? ` — passa do limite (${negociacao.desconto_maximo.toLocaleString('pt-BR')}%): vai para liberação no ERP`
          : null}
      </span>
    );
  }

  return (
    <div className={cn('grid gap-0.5 text-[11px] leading-snug', className)}>
      <input
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        onBlur={aplicar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        disabled={travado}
        inputMode="decimal"
        placeholder={travado ? 'Promoção' : texto(erp)}
        aria-label={`Preço combinado por ${un}`}
        className="h-8 w-full rounded-[8px] border border-line bg-white px-2 text-[12.5px] font-semibold tabular-nums text-ink outline-none placeholder:font-normal placeholder:text-muted-3 focus:border-accent disabled:bg-warm-2 disabled:text-muted"
      />
      <span className="text-muted">
        {travado
          ? 'Em promoção: sem ajuste'
          : `${negociacao ? 'ERP' : 'Tabela'} ${reais(erp)}/${un}`}
      </span>
      {efeito}
    </div>
  );
}
