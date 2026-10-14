import type { Metadata } from 'next';
import Link from 'next/link';
import { Package } from '@phosphor-icons/react/dist/ssr';
import { redirect } from 'next/navigation';
import { requireSession } from '@/features/auth/session';
import { ehVendedor } from '@/features/auth/vendedor';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import { formatBRL } from '@/lib/api/money';
import type { Pedido } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListaPedidos } from './_pedidos/lista';

export const metadata: Metadata = {
  title: 'Pedidos',
  description: 'Pedidos da empresa.',
};

/**
 * Pedidos da empresa logada.
 *
 * O filtro vive na query string (`?rascunho=1`) e não em estado de cliente:
 * assim a página continua sendo renderizada no servidor e o link é
 * compartilhável — mesma escolha da tela de busca.
 */
export default async function PedidosPage({
  searchParams,
}: {
  searchParams: Promise<{ rascunho?: string }>;
}) {
  const sessao = await requireSession();
  // Vendedor tem a lista dele, de todos os clientes.
  if (ehVendedor(sessao)) redirect('/vendedor/pedidos');
  const codparc = sessao.customer?.codparc;
  const { rascunho } = await searchParams;
  const soRascunhos = rascunho === '1';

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
    const qs = new URLSearchParams({
      customer_id: String(codparc),
      limit: '50',
    });
    if (soRascunhos) qs.set('rascunho', 'true');
    pedidos = await apiServer<Pedido[]>(`/orders?${qs}`);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) {
      redirect('/sair');
    }
    erro =
      err instanceof Error ? err.message : 'Não foi possível listar os pedidos.';
  }

  const total = pedidos.reduce((soma, p) => soma + p.valor, 0);
  const emRascunho = pedidos.filter((p) => p.rascunho).length;

  return (
    <main className="container-b2b py-8 loja:py-10">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] font-semibold tracking-[.22em] text-accent">
            MINHA EMPRESA
          </p>
          <h1 className="mt-1.5 text-[26px] font-extrabold tracking-[-.01em] text-ink">
            Pedidos
          </h1>
        </div>
        <Link
          href="/carrinho"
          className="text-[13.5px] font-bold text-accent hover:brightness-90"
        >
          Ir ao carrinho
        </Link>
      </header>

      {pedidos.length > 0 ? (
        <div className="mb-4 flex flex-wrap gap-2.5">
          <Resumo rotulo="Pedidos" valor={String(pedidos.length)} />
          <Resumo rotulo="Em rascunho" valor={String(emRascunho)} />
          <Resumo rotulo="Total" valor={formatBRL(total)} destaque />
        </div>
      ) : null}

      <div className="mb-4 flex gap-2">
        <Filtro href="/pedidos" ativo={!soRascunhos}>
          Todos
        </Filtro>
        <Filtro href="/pedidos?rascunho=1" ativo={soRascunhos}>
          Só rascunhos
        </Filtro>
      </div>

      {erro ? (
        <p className="rounded-control bg-danger-soft px-4 py-3 text-[13.5px] font-semibold text-danger">
          {erro}
        </p>
      ) : pedidos.length === 0 ? (
        <EmptyState
          title={soRascunhos ? 'Nenhum rascunho' : 'Nenhum pedido ainda'}
          description={
            soRascunhos
              ? 'Rascunho é o pedido que saiu do carrinho e ainda não foi confirmado.'
              : 'Quando o envio confirmar no ERP, ele aparece aqui.'
          }
          icon={<Package size={36} />}
          action={
            <Link
              href="/busca"
              className="inline-flex h-control-sm items-center rounded-control bg-accent px-4 text-[13px] font-extrabold text-white shadow-accent-sm hover:brightness-95"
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

function Resumo({
  rotulo,
  valor,
  destaque,
}: {
  rotulo: string;
  valor: string;
  destaque?: boolean;
}) {
  return (
    <span className="inline-flex items-baseline gap-2 rounded-pill border border-line-strong bg-card px-3.5 py-2 text-[12.5px] text-muted">
      {rotulo}
      <span
        className={`text-[14px] font-extrabold ${destaque ? 'text-success' : 'text-ink'}`}
      >
        {valor}
      </span>
    </span>
  );
}

function Filtro({
  href,
  ativo,
  children,
}: {
  href: string;
  ativo: boolean;
  children: string;
}) {
  return (
    <Link
      href={href}
      className={`inline-flex h-control-row items-center rounded-pill px-4 text-[12.5px] font-extrabold tracking-[.06em] transition-colors ${
        ativo
          ? 'bg-accent text-white'
          : 'border border-line-strong bg-card text-ink-2 hover:border-disabled'
      }`}
    >
      {children}
    </Link>
  );
}
