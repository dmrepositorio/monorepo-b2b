'use client';

import { useEffect, useRef, useState } from 'react';
import { CaretDown, CaretUp, CircleNotch, MagnifyingGlass, Plus } from '@phosphor-icons/react';
import { apiClient } from '@/lib/api/client';
import type { ListaProdutos, Produto } from '@/lib/api/types';
import { formatBRL } from '@/lib/api/money';
import { minimo } from '@/lib/api/qty';
import { produtoNaUnidade } from '@/lib/api/unidades';
import { useCart } from '@/features/cart/cart-provider';
import { ProductImage } from '@/components/product/ProductImage';
import { SimilaresStrip } from '@/components/product/Similares';
import { SeletorUnidade } from '@/components/product/SeletorUnidade';

/**
 * Busca de produtos do PDV: a mesma do catálogo (código, referência,
 * descrição, marca, código do fabricante, similares), já com o preço do
 * cliente. Enter na busca vai para a quantidade do primeiro; Enter na
 * quantidade adiciona e volta para a busca.
 */
export function ProdutosPdv({
  codemp,
  codparc,
}: {
  codemp: number;
  codparc: number | null;
}) {
  const [termo, setTermo] = useState('');
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (codparc) campo.current?.focus();
  }, [codparc]);

  useEffect(() => {
    const t = termo.trim();
    if (t.length < 2 || !codparc) {
      setProdutos([]);
      return;
    }
    let ativo = true;
    const id = setTimeout(async () => {
      setCarregando(true);
      setErro(null);
      try {
        const qs = new URLSearchParams({
          search: t,
          codemp: String(codemp || 1),
          codparc: String(codparc),
          limit: '40',
          estrito: 'true',
        });
        const r = await apiClient<ListaProdutos>(`/products?${qs}`);
        if (ativo) setProdutos(r.produtos);
      } catch (err) {
        if (ativo) setErro(err instanceof Error ? err.message : 'Falha na busca.');
      } finally {
        if (ativo) setCarregando(false);
      }
    }, 350);
    return () => {
      ativo = false;
      clearTimeout(id);
    };
  }, [termo, codemp, codparc]);

  function voltarParaBusca() {
    campo.current?.focus();
    campo.current?.select();
  }

  return (
    <section className="rounded-card border border-line bg-card">
      <div className="border-b border-line p-4">
        <div className="relative">
          <MagnifyingGlass
            size={18}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            ref={campo}
            value={termo}
            disabled={!codparc}
            onChange={(e) => setTermo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'ArrowDown') {
                e.preventDefault();
                lista.current?.querySelector<HTMLInputElement>('input[data-qtd]')?.select();
              }
            }}
            placeholder={
              codparc
                ? 'Produto: código, referência, descrição, marca, fabricante…'
                : 'Escolha o cliente para buscar produtos'
            }
            className="h-control-lg w-full rounded-control border border-line-strong bg-card pl-10 pr-10 text-[15px] text-ink outline-none transition placeholder:text-muted focus:border-accent disabled:bg-warm-1"
            autoComplete="off"
          />
          {carregando ? (
            <CircleNotch size={18} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-muted" />
          ) : null}
        </div>
      </div>

      <div ref={lista}>
        {erro ? <p className="p-4 text-[13px] font-semibold text-danger">{erro}</p> : null}
        {!erro && termo.trim().length >= 2 && !carregando && produtos.length === 0 ? (
          <p className="p-4 text-[13px] text-muted">Nenhum produto com esse termo.</p>
        ) : null}
        {produtos.map((p) => (
          <LinhaProduto key={p.codprod} produto={p} onAdicionado={voltarParaBusca} />
        ))}
      </div>
    </section>
  );
}

function LinhaProduto({
  produto: produtoBase,
  onAdicionado,
}: {
  produto: Produto;
  onAdicionado: () => void;
}) {
  const { adicionarComAviso, qtyOf, itens } = useCart();
  // Unidade escolhida: preço, saldo e passo passam a ser os dela.
  const [codvol, setCodvol] = useState<string | null>(null);
  const produto = produtoNaUnidade(produtoBase, codvol);
  const unidade = produto.unidade?.trim() || '';
  const min = minimo(produto.agrupamento_minimo);
  const [qtd, setQtd] = useState(String(min));
  const [similares, setSimilares] = useState(false);
  const [ok, setOk] = useState(false);
  const [adicionando, setAdicionando] = useState(false);
  const noPedido = qtyOf(produto.codprod);
  const unidadeNoPedido = itens.find((it) => it.codprod === produto.codprod)?.unidade;

  function trocarUnidade(novo: string) {
    setCodvol(novo);
    setQtd(String(minimo(produtoNaUnidade(produtoBase, novo).agrupamento_minimo)));
  }

  async function adicionar() {
    const n = Math.max(Number(qtd) || 0, 0);
    if (!n || adicionando) return;
    setAdicionando(true);
    try {
      const confirmado = await adicionarComAviso(produto, n);
      if (!confirmado) return;
      setQtd(String(min));
      setOk(true);
      setTimeout(() => setOk(false), 1200);
      onAdicionado();
    } finally {
      setAdicionando(false);
    }
  }

  return (
    <div className="border-b border-line-soft last:border-b-0">
      <div className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-3 px-4 py-2.5 hover:bg-warm-4 sm:grid-cols-[44px_minmax(0,1fr)_auto]">
        <ProductImage
          src={produto.imagem}
          alt={produto.descrprod ?? `Produto ${produto.codprod}`}
          size="row"
          className="h-11 w-11 rounded-[8px]"
        />
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-bold text-ink">
            <span className="font-mono text-accent">{produto.codprod}</span> {produto.descrprod}
          </p>
          <p className="truncate text-[12px] text-muted">
            {produto.referencia ?? '—'}
            {produto.marca ? ` · ${produto.marca}` : ''}
            {' · '}
            {typeof produto.disponivel === 'number' &&
            Number.isFinite(produto.disponivel) ? (
              <span
                className={
                  produto.disponivel > 0 ? 'font-semibold text-success' : ''
                }
              >
                {produto.disponivel > 0
                  ? `estoque ${produto.disponivel} ${unidade}`.trim()
                  : 'sem estoque'}
              </span>
            ) : (
              <span>estoque sob consulta</span>
            )}
            {noPedido > 0 ? (
              <span className="font-extrabold text-success">
                {' '}
                · no pedido: {noPedido}
                {unidadeNoPedido ? ` ${unidadeNoPedido}` : ''}
              </span>
            ) : null}
            {' · '}
            <button
              type="button"
              onClick={() => setSimilares((v) => !v)}
              className="inline-flex items-center gap-0.5 font-semibold text-accent"
            >
              similares {similares ? <CaretUp size={11} /> : <CaretDown size={11} />}
            </button>
          </p>
        </div>
        <div className="col-span-2 flex flex-wrap items-center justify-end gap-2 sm:col-span-1">
          <SeletorUnidade unidades={produtoBase.unidades} valor={codvol} onChange={trocarUnidade} />
          <span className="w-[92px] text-right text-[14px] font-extrabold text-ink">
            {produto.preco_original != null ? (
              <s className="block text-[11px] font-semibold text-muted">
                {formatBRL(produto.preco_original)}
              </s>
            ) : null}
            {produto.preco == null ? '—' : formatBRL(produto.preco)}
            {produto.preco != null && unidade ? (
              <span className="block text-[11px] font-semibold text-muted">/{unidade}</span>
            ) : null}
          </span>
          <input
            data-qtd
            type="number"
            min={min}
            step={min}
            value={qtd}
            onChange={(e) => setQtd(e.target.value)}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                adicionar();
              }
            }}
            aria-label="Quantidade"
            className="h-[36px] w-[64px] rounded-control border border-line-strong bg-card px-2 text-center text-[14px] font-bold text-ink outline-none focus:border-accent"
          />
          <button
            type="button"
            onClick={adicionar}
            aria-label="Adicionar ao pedido"
            className={`flex h-[36px] items-center gap-1 rounded-control px-3 text-[12.5px] font-extrabold text-white transition hover:brightness-95 ${
              ok ? 'bg-success' : 'bg-accent'
            }`}
          >
            <Plus size={14} weight="bold" />
            {ok ? 'Ok' : 'Add'}
          </button>
        </div>
      </div>
      {similares ? (
        <div className="bg-warm-4 pt-3">
          <SimilaresStrip codprod={produto.codprod} />
        </div>
      ) : null}
    </div>
  );
}
