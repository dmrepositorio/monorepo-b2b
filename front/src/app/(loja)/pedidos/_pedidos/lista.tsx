import Link from 'next/link';
import type { Pedido } from '@/lib/api/types';
import { Price } from '@/components/ui/Price';
import { Pill } from '@/components/ui/Pill';

export function ListaPedidos({ pedidos }: { pedidos: Pedido[] }) {
  return (
    <div className="overflow-hidden rounded-card border border-line bg-card shadow-card">
      <table className="w-full min-w-[640px] border-collapse text-left">
        <thead>
          <tr className="border-b border-line text-[11px] font-extrabold uppercase tracking-[0.06em] text-muted">
            <th className="px-5 py-3 font-extrabold">Pedido</th>
            <th className="px-3 py-3 font-extrabold">Data</th>
            <th className="px-3 py-3 font-extrabold">Status</th>
            <th className="px-3 py-3 font-extrabold">Valor</th>
            <th className="px-5 py-3 font-extrabold">
              <span className="sr-only">Abrir</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {pedidos.map((p) => (
            <tr key={p.nunota} className="border-b border-line-soft last:border-0">
              <td className="px-5 py-3.5">
                <Link
                  href={`/pedidos/${p.nunota}`}
                  className="font-mono text-[13px] font-bold text-ink hover:text-accent"
                >
                  {p.nunota}
                </Link>
                {p.numnota ? (
                  <span className="mt-0.5 block text-[11px] text-muted">
                    Nota {p.numnota}
                  </span>
                ) : null}
              </td>
              <td className="px-3 py-3.5 text-[13px] text-ink-2">
                {p.dtneg ?? '—'}
              </td>
              <td className="px-3 py-3.5">
                <Pill
                  variant={p.rascunho ? 'muted' : p.pendente ? 'soft' : 'success'}
                >
                  {p.rascunho ? 'Rascunho' : p.status_desc ?? p.status ?? '—'}
                </Pill>
              </td>
              <td className="px-3 py-3.5">
                <Price value={p.valor} className="text-[15px]" />
              </td>
              <td className="px-5 py-3.5 text-right">
                <Link
                  href={`/pedidos/${p.nunota}`}
                  className="text-[12.5px] font-bold text-accent hover:text-accent-ink"
                >
                  Abrir
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
