import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Package } from '@phosphor-icons/react/dist/ssr';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import { formatBRL } from '@/lib/api/money';
import type { Pedido } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListaPedidos } from '../../pedidos/_pedidos/lista';
import { CabecalhoVendedor, Erro, botaoPrimario } from '../_vendedor/ui';

export const metadata: Metadata = { title: 'Pedidos do vendedor' };

/**
 * Pedidos do vendedor, de todos os clientes (`seller_id`), como a aba
 * Pedidos do app. `?cliente=1` restringe ao cliente em atendimento.
 */
export default async function PedidosVendedorPage({
  searchParams,
}: {
  searchParams: Promise<{ rascunho?: string; cliente?: string }>;
}) {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'pedidos.ver')) redirect('/vendedor');
  const { rascunho, cliente } = await searchParams;
  const soRascunhos = rascunho === '1';
  const codparc = cliente === '1' ? sessao.customer?.codparc : undefined;

  let pedidos: Pedido[] = [];
  let erro: string | null = null;
  try {
    const qs = new URLSearchParams({ limit: '50' });
    if (codparc) qs.set('customer_id', String(codparc));
    else qs.set('seller_id', String(sessao.codvend));
    if (soRascunhos) qs.set('rascunho', 'true');
    pedidos = await apiServer<Pedido[]>(`/orders?${qs}`);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) redirect('/sair');
    erro = err instanceof Error ? err.message : 'Não foi possível listar os pedidos.';
  }

  const total = pedidos.reduce((soma, p) => soma + p.valor, 0);
  const href = (r: boolean, c: boolean) => {
    const p = new URLSearchParams();
    if (r) p.set('rascunho', '1');
    if (c) p.set('cliente', '1');
    const s = p.toString();
    return s ? `/vendedor/pedidos?${s}` : '/vendedor/pedidos';
  };

  return (
    <>
      <CabecalhoVendedor
        titulo="Pedidos"
        acao={
          <Link href={sessao.customer ? '/busca' : '/vendedor/clientes'} className={botaoPrimario}>
            Novo pedido
          </Link>
        }
      />

      {pedidos.length > 0 ? (
        <div className="mb-4 flex flex-wrap gap-2.5">
          <span className="inline-flex items-baseline gap-2 rounded-pill border border-line-strong bg-card px-3.5 py-2 text-[12.5px] text-muted">
            Pedidos <span className="text-[14px] font-extrabold text-ink">{pedidos.length}</span>
          </span>
          <span className="inline-flex items-baseline gap-2 rounded-pill border border-line-strong bg-card px-3.5 py-2 text-[12.5px] text-muted">
            Total <span className="text-[14px] font-extrabold text-success">{formatBRL(total)}</span>
          </span>
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-2">
        <Filtro href={href(false, !!codparc)} ativo={!soRascunhos}>Todos</Filtro>
        <Filtro href={href(true, !!codparc)} ativo={soRascunhos}>Só rascunhos</Filtro>
        {sessao.customer ? (
          <Filtro href={href(soRascunhos, !codparc)} ativo={!!codparc}>
            {`Só ${sessao.customer.nomeparc ?? 'cliente atual'}`}
          </Filtro>
        ) : null}
      </div>

      {erro ? (
        <Erro>{erro}</Erro>
      ) : pedidos.length === 0 ? (
        <EmptyState
          title={soRascunhos ? 'Nenhum rascunho' : 'Nenhum pedido ainda'}
          description="Os pedidos enviados aparecem aqui."
          icon={<Package size={36} />}
        />
      ) : (
        <ListaPedidos pedidos={pedidos} mostrarCliente />
      )}
    </>
  );
}

function Filtro({ href, ativo, children }: { href: string; ativo: boolean; children: string }) {
  return (
    <Link
      href={href}
      className={`inline-flex h-control-row items-center rounded-pill px-4 text-[12.5px] font-extrabold tracking-[.06em] transition-colors ${
        ativo ? 'bg-accent text-white' : 'border border-line-strong bg-card text-ink-2 hover:border-disabled'
      }`}
    >
      {children}
    </Link>
  );
}
