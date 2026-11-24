import type { Metadata } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { FilePdf } from '@phosphor-icons/react/dist/ssr';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import { formatBRL } from '@/lib/api/money';
import type { OrcamentoResumo } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { BuscaViva } from '../_vendedor/busca-viva';
import {
  CabecalhoVendedor,
  Erro,
  botaoPrimario,
  botaoSecundario,
} from '../_vendedor/ui';
import { ListaOrcamentos } from './_orcamentos/lista';

export const metadata: Metadata = { title: 'Orçamentos salvos' };

const POR_PAGINA = 50;

export default async function OrcamentosVendedorPage({
  searchParams,
}: {
  searchParams: Promise<{
    cliente?: string;
    busca?: string;
    pagina?: string;
  }>;
}) {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'pedidos.ver')) redirect('/vendedor');

  const { cliente, busca = '', pagina: paginaRaw } = await searchParams;
  const pagina = Math.max(Number(paginaRaw) || 1, 1);
  const codparc = cliente === '1' ? sessao.customer?.codparc : undefined;

  let orcamentos: OrcamentoResumo[] = [];
  let erro: string | null = null;
  try {
    const qs = new URLSearchParams({
      limit: String(POR_PAGINA),
      pagina: String(pagina),
    });
    if (busca.trim()) qs.set('busca', busca.trim());
    if (codparc) qs.set('customer_id', String(codparc));
    orcamentos = await apiServer<OrcamentoResumo[]>(`/orcamentos?${qs}`);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) redirect('/sair');
    erro =
      err instanceof Error
        ? err.message
        : 'Não foi possível listar os orçamentos.';
  }

  const total = orcamentos.reduce((soma, o) => soma + o.valor_total, 0);
  const href = (c: boolean, pag = 1) => {
    const p = new URLSearchParams();
    if (c) p.set('cliente', '1');
    if (busca.trim()) p.set('busca', busca.trim());
    if (pag > 1) p.set('pagina', String(pag));
    const s = p.toString();
    return s ? `/vendedor/orcamentos?${s}` : '/vendedor/orcamentos';
  };

  return (
    <>
      <CabecalhoVendedor
        titulo="Orçamentos"
        acao={
          <Link href="/vendedor/pdv" className={botaoPrimario}>
            Novo pedido / orçamento
          </Link>
        }
      />

      <Suspense>
        <BuscaViva
          param="busca"
          placeholder="Nº do orçamento, CNPJ ou nome do cliente"
        />
      </Suspense>

      {orcamentos.length > 0 ? (
        <div className="mb-4 flex flex-wrap gap-2.5">
          <span className="inline-flex items-baseline gap-2 rounded-pill border border-line-strong bg-card px-3.5 py-2 text-[12.5px] text-muted">
            Página {pagina}{' '}
            <span className="text-[14px] font-extrabold text-ink">
              {orcamentos.length}{' '}
              {orcamentos.length === 1 ? 'orçamento' : 'orçamentos'}
            </span>
          </span>
          <span className="inline-flex items-baseline gap-2 rounded-pill border border-line-strong bg-card px-3.5 py-2 text-[12.5px] text-muted">
            Total da página{' '}
            <span className="text-[14px] font-extrabold text-success">
              {formatBRL(total)}
            </span>
          </span>
        </div>
      ) : null}

      {sessao.customer ? (
        <div className="mb-4 flex flex-wrap gap-2">
          <Link
            href={href(false)}
            className={`inline-flex h-control-row items-center rounded-pill px-4 text-[12.5px] font-extrabold tracking-[.06em] transition-colors ${
              !codparc
                ? 'bg-accent text-white'
                : 'border border-line-strong bg-card text-ink-2 hover:border-disabled'
            }`}
          >
            Todos
          </Link>
          <Link
            href={href(true)}
            className={`inline-flex h-control-row items-center rounded-pill px-4 text-[12.5px] font-extrabold tracking-[.06em] transition-colors ${
              codparc
                ? 'bg-accent text-white'
                : 'border border-line-strong bg-card text-ink-2 hover:border-disabled'
            }`}
          >
            {`Só ${sessao.customer.nomeparc ?? 'cliente atual'}`}
          </Link>
        </div>
      ) : null}

      {erro ? (
        <Erro>{erro}</Erro>
      ) : orcamentos.length === 0 ? (
        <EmptyState
          title={
            busca ? 'Nenhum orçamento encontrado' : 'Nenhum orçamento salvo ainda'
          }
          description={
            busca
              ? 'Confira o número, o CNPJ ou o nome do cliente.'
              : 'Use o botão Orçamento na tela de pedido para gerar e salvar PDFs aqui.'
          }
          icon={<FilePdf size={36} />}
        />
      ) : (
        <>
          <ListaOrcamentos inicial={orcamentos} />
          {pagina > 1 || orcamentos.length === POR_PAGINA ? (
            <nav className="mt-4 flex items-center justify-between gap-3">
              {pagina > 1 ? (
                <Link href={href(!!codparc, pagina - 1)} className={botaoSecundario}>
                  ← Anterior
                </Link>
              ) : (
                <span />
              )}
              <span className="text-[13px] font-semibold text-muted">
                Página {pagina}
              </span>
              {orcamentos.length === POR_PAGINA ? (
                <Link href={href(!!codparc, pagina + 1)} className={botaoSecundario}>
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
