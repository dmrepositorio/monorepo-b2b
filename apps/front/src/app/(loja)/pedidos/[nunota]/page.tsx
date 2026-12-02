import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSession } from '@/features/auth/session';
import { ehEmpresaComCnpj, ehVendedor } from '@/features/auth/vendedor';
import { formatBRL } from '@/lib/api/money';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import type { Pedido } from '@/lib/api/types';
import { Price } from '@/components/ui/Price';
import { ProductImage } from '@/components/product/ProductImage';
import { Pill } from '@/components/ui/Pill';
import { PagamentoOnlinePedido } from './pagamento-pedido';

type Props = { params: Promise<{ nunota: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { nunota } = await params;
  return { title: `Pedido ${nunota}` };
}

export default async function PedidoDetalhePage({ params }: Props) {
  const sessao = await requireSession();
  const voltar = ehVendedor(sessao) ? '/vendedor/pedidos' : '/pedidos';
  const { nunota: raw } = await params;
  const nunota = Number(raw);
  if (!Number.isInteger(nunota) || nunota < 1) notFound();

  let pedido: Pedido;
  try {
    pedido = await apiServer<Pedido>(`/orders/${nunota}`);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 404) notFound();
    throw err;
  }

  const itens = pedido.itens ?? [];
  const subtotal = itens.reduce((soma, it) => soma + it.valor_total, 0);

  return (
    <main className="container-b2b py-8 loja:py-10">
      <Link
        href={voltar}
        className="text-[13px] font-bold text-muted hover:text-ink"
      >
        ← Pedidos
      </Link>

      <header className="mt-4 mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-extrabold text-ink">
            Pedido {pedido.nunota}
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            {pedido.dtneg ?? ''}
            {pedido.nomeparc ? ` · ${pedido.nomeparc}` : ''}
            {pedido.numnota ? ` · nota ${pedido.numnota}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Pill variant={pedido.rascunho ? 'muted' : 'success'}>
            {pedido.rascunho
              ? 'Rascunho'
              : pedido.status_desc ?? pedido.status ?? '—'}
          </Pill>
          <Price value={pedido.valor} className="text-[22px]" />
        </div>
      </header>

      {pedido.avisos && pedido.avisos.length > 0 ? (
        <ul className="mb-5 space-y-1 rounded-control border border-warn-line bg-warn-bg px-4 py-3 text-[13.5px] text-ink-2">
          {pedido.avisos.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : null}

      <div className="grid items-start gap-5 loja:grid-cols-[1fr_340px]">
      <section className="overflow-x-auto rounded-card border border-line bg-card shadow-card">
        <h2 className="border-b border-line px-5 py-4 text-[15px] font-extrabold">
          Itens
        </h2>
        {itens.length === 0 ? (
          <p className="px-5 py-8 text-[13px] text-muted">
            Este pedido não trouxe itens na listagem.
          </p>
        ) : (
          <table className="w-full min-w-[560px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line text-[11px] font-extrabold uppercase tracking-[0.06em] text-muted">
                <th className="w-[76px] px-4 py-3 font-extrabold"> </th>
                <th className="px-2 py-3 font-extrabold">Produto</th>
                <th className="px-2 py-3 font-extrabold">Qtd</th>
                <th className="px-2 py-3 font-extrabold">Unit.</th>
                <th className="px-4 py-3 font-extrabold">Total</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((it) => (
                <tr key={it.sequencia} className="border-b border-line-soft last:border-0">
                  <td className="px-4 py-3">
                    <ProductImage
                      src={null}
                      alt={it.descrprod ?? `Produto ${it.codprod}`}
                      size="cart"
                      className="rounded-[10px]"
                    />
                  </td>
                  <td className="px-2 py-3">
                    <Link
                      href={`/produto/${it.codprod}`}
                      className="text-[14px] font-bold text-ink hover:text-accent"
                    >
                      {it.descrprod ?? `Produto ${it.codprod}`}
                    </Link>
                    <p className="mt-1 font-mono text-[11px] text-muted-2">
                      {it.codprod}
                      {it.referencia ? ` · ${it.referencia}` : ''}
                    </p>
                  </td>
                  <td className="px-2 py-3 tabular-nums text-[13px] font-semibold">
                    {it.quantidade}
                    {it.unidade ? ` ${it.unidade}` : ''}
                  </td>
                  <td className="px-2 py-3">
                    {/* Líquido; o preço do ERP riscado quando houve desconto
                        (ajuste do vendedor ou promoção). Os dois vêm
                        arredondados em centavos: 1 centavo é arredondamento. */}
                    <Price
                      value={it.valor_unitario}
                      original={
                        it.desconto_percentual > 0 || it.preco_base - it.valor_unitario > 0.01
                          ? it.preco_base
                          : null
                      }
                      className="text-[13px]"
                    />
                    {it.preco_base > 0 && it.valor_unitario - it.preco_base > 0.01 ? (
                      <p className="mt-0.5 text-[11px] text-muted">
                        ERP {formatBRL(it.preco_base)}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <Price value={it.valor_total} className="text-[14px] text-success" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <aside className="grid gap-4">
        {pedido.rascunho && ehEmpresaComCnpj(sessao) ? (
          <PagamentoOnlinePedido nunota={pedido.nunota} />
        ) : null}

        <Bloco titulo="Cliente">
          <Dado rotulo="Nome" valor={pedido.nomeparc} />
          <Dado rotulo="Código" valor={String(pedido.codparc)} />
          <Dado rotulo="CNPJ/CPF" valor={documento(pedido.cgc_cpf)} />
        </Bloco>

        <Bloco titulo="Valores">
          <Dado rotulo={`Itens (${itens.length})`} valor={formatBRL(subtotal)} />
          {pedido.desconto ? (
            <Dado rotulo="Desconto" valor={`- ${formatBRL(pedido.desconto)}`} />
          ) : null}
          <Dado rotulo="Frete" valor={formatBRL(pedido.frete?.valor ?? 0)} />
          <div className="mt-1 flex justify-between border-t border-line pt-3 text-[15px] font-extrabold text-ink">
            <span>Total do pedido</span>
            <span>{formatBRL(pedido.valor)}</span>
          </div>
        </Bloco>

        <Bloco titulo="Pagamento e entrega">
          <Dado rotulo="Pagamento" valor={pedido.pagamento?.descricao ?? null} />
          <Dado
            rotulo="Tipo de frete"
            valor={pedido.frete?.cif_fob_desc ?? pedido.frete?.cif_fob ?? null}
          />
          <Dado rotulo="Transportadora" valor={parceiro(pedido.transportadora)} />
          {pedido.redespacho &&
          pedido.redespacho.codparc !== pedido.transportadora?.codparc ? (
            <Dado rotulo="Redespacho" valor={parceiro(pedido.redespacho)} />
          ) : null}
        </Bloco>

        {pedido.observacao ? (
          <Bloco titulo="Observação">
            <p className="whitespace-pre-line text-[13.5px] text-ink-2">{pedido.observacao}</p>
          </Bloco>
        ) : null}
      </aside>
      </div>
    </main>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="rounded-card border border-line bg-card p-5 shadow-card">
      <h2 className="mb-2 text-[15px] font-extrabold text-ink">{titulo}</h2>
      {children}
    </section>
  );
}

function Dado({ rotulo, valor }: { rotulo: string; valor: string | null | undefined }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-[13.5px]">
      <span className="text-muted">{rotulo}</span>
      <span className="text-right font-semibold text-ink">{valor || '—'}</span>
    </div>
  );
}

function parceiro(p: { codparc: number; nome: string | null } | null | undefined) {
  return p ? `${p.nome ?? ''} (${p.codparc})`.trim() : null;
}

function documento(doc: string | null | undefined) {
  const d = (doc ?? '').replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return doc ?? null;
}
