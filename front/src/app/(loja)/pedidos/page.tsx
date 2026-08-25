import type { Metadata } from 'next';
import Link from 'next/link';
import { Package } from '@phosphor-icons/react/dist/ssr';
import { requireSession } from '@/features/auth/session';
import { apiServer } from '@/lib/api/server';
import type { Pedido } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListaPedidos } from './_pedidos/lista';

export const metadata: Metadata = {
  title: 'Pedidos',
  description: 'Pedidos da empresa.',
};

export default async function PedidosPage() {
  const sessao = await requireSession();
  const codparc = sessao.customer?.codparc;

  if (!codparc) {
    return (
      <main className="container-b2b py-10">
        <h1 className="mb-6 text-[24px] font-extrabold text-ink">Pedidos</h1>
        <EmptyState
          title="Cliente não vinculado"
          description="Esta sessão não tem parceiro. Entre de novo com o CNPJ da empresa."
          icon={<Package size={36} />}
        />
      </main>
    );
  }

  let pedidos: Pedido[] = [];
  let erro: string | null = null;
  try {
    pedidos = await apiServer<Pedido[]>(
      `/orders?customer_id=${codparc}&limit=50`,
    );
  } catch (err) {
    erro = err instanceof Error ? err.message : 'Não foi possível listar os pedidos.';
  }

  return (
    <main className="container-b2b py-8 loja:py-10">
      <header className="mb-6 flex items-end justify-between gap-4">
        <h1 className="text-[24px] font-extrabold text-ink">Pedidos</h1>
        <Link
          href="/carrinho"
          className="text-[13px] font-bold text-accent hover:text-accent-ink"
        >
          Ir ao carrinho
        </Link>
      </header>

      {erro ? (
        <p className="rounded-control bg-danger-soft px-4 py-3 text-[13.5px] font-semibold text-danger">
          {erro}
        </p>
      ) : pedidos.length === 0 ? (
        <EmptyState
          title="Nenhum pedido ainda"
          description="Quando o envio confirmar no ERP, ele aparece aqui."
          icon={<Package size={36} />}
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
        <ListaPedidos pedidos={pedidos} />
      )}
    </main>
  );
}
