import type { Metadata } from 'next';
import { Suspense } from 'react';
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
import { BuscaViva } from '../_vendedor/busca-viva';
import { CabecalhoVendedor, Erro, botaoPrimario, botaoSecundario } from '../_vendedor/ui';

export const metadata: Metadata = { title: 'Pedidos do vendedor' };

const POR_PAGINA = 50;

/**
 * Pedidos do vendedor, de todos os clientes (`seller_id`), como a aba
 * Pedidos do app. `?cliente=1` restringe ao cliente em atendimento;
 * `?busca=` procura por número do pedido/nota, CNPJ/CPF ou nome.
 */
export default async function PedidosVendedorPage({
  searchParams,
}: {
  searchParams: Promise<{
    rascunho?: string;
    cliente?: string;
    busca?: string;
    pagina?: string;
  }>;
}) {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'pedidos.ver')) redirect('/vendedor');
  const { rascunho, cliente, busca = '', pagina: paginaRaw } = await searchParams;
  const pagina = Math.max(Number(paginaRaw) || 1, 1);
  const soRascunhos = rascunho === '1';
  const codparc = cliente === '1' ? sessao.customer?.codparc : undefined;

  let pedidos: Pedido[] = [];
  let erro: string | null = null;
  try {
    const qs = new URLSearchParams({ limit: String(POR_PAGINA), pagina: String(pagina) });
    if (busca.trim()) qs.set('busca', busca.trim());
    if (codparc) qs.set('customer_id', String(codparc));
    else qs.set('seller_id', String(sessao.codvend));
    if (soRascunhos) qs.set('rascunho', 'true');
    pedidos = await apiServer<Pedido[]>(`/orders?${qs}`);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) redirect('/sair');
    erro = err instanceof Error ? err.message : 'Não foi possível listar os pedidos.';
  }

  const total = pedidos.reduce((soma, p) => soma + p.valor, 0);
  const href = (r: boolean, c: boolean, pag = 1) => {
    const p = new URLSearchParams();
    if (r) p.set('rascunho', '1');
    if (c) p.set('cliente', '1');
    if (busca.trim()) p.set('busca', busca.trim());
    if (pag > 1) p.set('pagina', String(pag));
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

      <Suspense>
        <BuscaViva param="busca" placeholder="Nº do pedido, CNPJ/CPF ou nome do cliente" />
      </Suspense>

      {pedidos.length > 0 ? (
        <div className="mb-4 flex flex-wrap gap-2.5">
          <span className="inline-flex items-baseline gap-2 rounded-pill border border-line-strong bg-card px-3.5 py-2 text-[12.5px] text-muted">
            Página {pagina}{' '}
            <span className="text-[14px] font-extrabold text-ink">{pedidos.length} pedidos</span>
          </span>
          <span className="inline-flex items-baseline gap-2 rounded-pill border border-line-strong bg-card px-3.5 py-2 text-[12.5px] text-muted">
            Total da página <span className="text-[14px] font-extrabold text-success">{formatBRL(total)}</span>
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
          title={
            busca ? 'Nenhum pedido encontrado' : soRascunhos ? 'Nenhum rascunho' : 'Nenhum pedido ainda'
          }
          description={
            busca ? 'Confira o número, o CNPJ ou o nome.' : 'Os pedidos enviados aparecem aqui.'
          }
          icon={<Package size={36} />}
        />
      ) : (
        <>
          <ListaPedidos pedidos={pedidos} mostrarCliente />
          {pagina > 1 || pedidos.length === POR_PAGINA ? (
            <nav className="mt-4 flex items-center justify-between gap-3">
              {pagina > 1 ? (
                <Link href={href(soRascunhos, !!codparc, pagina - 1)} className={botaoSecundario}>
                  ← Anterior
                </Link>
              ) : (
                <span />
              )}
              <span className="text-[13px] font-semibold text-muted">Página {pagina}</span>
              {pedidos.length === POR_PAGINA ? (
                <Link href={href(soRascunhos, !!codparc, pagina + 1)} className={botaoSecundario}>
                  Próxima →
                </Link>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </>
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
