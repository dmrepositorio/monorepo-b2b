import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireSession } from '@/features/auth/session';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import type { Pedido } from '@/lib/api/types';
import { Price } from '@/components/ui/Price';
import { ProductImage } from '@/components/product/ProductImage';
import { Pill } from '@/components/ui/Pill';

type Props = { params: Promise<{ nunota: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { nunota } = await params;
  return { title: `Pedido ${nunota}` };
}

export default async function PedidoDetalhePage({ params }: Props) {
  await requireSession();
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

  return (
    <main className="container-b2b py-8 loja:py-10">
      <Link
        href="/pedidos"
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

      <section className="overflow-hidden rounded-card border border-line bg-card shadow-card">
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
                    <Price value={it.valor_unitario} className="text-[13px]" />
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
    </main>
  );
}
