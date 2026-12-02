import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { Users } from '@phosphor-icons/react/dist/ssr';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import type { ClienteSessao } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { BotaoAtender } from '../_vendedor/atendimento';
import { BuscaViva } from '../_vendedor/busca-viva';
import {
  CabecalhoVendedor,
  Erro,
  botaoPrimario,
  botaoSecundario,
  documentoFormatado,
} from '../_vendedor/ui';

export const metadata: Metadata = { title: 'Clientes' };

const POR_PAGINA = 50;

const FILTROS = [
  { valor: '', label: 'Todos' },
  { valor: 'ativos', label: 'Ativos' },
  { valor: 'inativos', label: 'Inativos' },
  { valor: 'pj', label: 'PJ' },
  { valor: 'pf', label: 'PF' },
  { valor: 'email', label: 'Com e-mail' },
] as const;

const ORDENS = [
  { valor: '', label: 'Nome A-Z' },
  { valor: 'za', label: 'Nome Z-A' },
  { valor: 'cod', label: 'Código' },
] as const;

type Busca = { q?: string; f?: string; o?: string; pagina?: string };

type ListaClientes = {
  items: ClienteSessao[];
  total: number;
  pagina: number;
  limit: number;
  total_paginas: number;
};

/**
 * Carteira paginada do vendedor (`/customers/lista`). Busca, filtros e
 * ordenação correm no ERP sobre toda a carteira — sem corte em 50 clientes.
 */
export default async function ClientesPage({
  searchParams,
}: {
  searchParams: Promise<Busca>;
}) {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'clientes.ver')) redirect('/vendedor');
  const { q = '', f = '', o = '', pagina: paginaRaw } = await searchParams;
  const pagina = Math.max(Number(paginaRaw) || 1, 1);
  // CNPJ colado com pontuação vira só dígitos: a API busca CNPJ por dígitos.
  const termo = /^[\d.\-/\s]+$/.test(q.trim()) ? q.replace(/\D/g, '') : q.trim();

  const ativo = f === 'ativos' ? 'S' : f === 'inativos' ? 'N' : 'todos';
  const paramsApi = new URLSearchParams({
    ativo,
    ordem: o === 'za' || o === 'cod' ? o : 'az',
    pagina: String(pagina),
    limit: String(POR_PAGINA),
  });
  if (termo) paramsApi.set('search', termo);
  if (f === 'pf') paramsApi.set('tipo', 'F');
  else if (f === 'pj') paramsApi.set('tipo', 'J');
  else if (f === 'email') paramsApi.set('com_email', 'true');

  let lista: ClienteSessao[] = [];
  let total = 0;
  let totalPaginas = 1;
  let erro: string | null = null;
  try {
    const res = await apiServer<ListaClientes>(`/customers/lista?${paramsApi}`);
    lista = res.items;
    total = res.total;
    totalPaginas = res.total_paginas;
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) redirect('/sair');
    erro = err instanceof Error ? err.message : 'Não foi possível listar os clientes.';
  }

  const qs = (mudar: Partial<Busca>) => {
    const p = new URLSearchParams();
    const mudouFiltro = 'q' in mudar || 'f' in mudar || 'o' in mudar;
    const v = {
      q: termo,
      f,
      o,
      pagina: mudouFiltro ? '' : pagina > 1 ? String(pagina) : '',
      ...mudar,
    };
    if (v.pagina === '1') v.pagina = '';
    for (const [k, val] of Object.entries(v)) if (val) p.set(k, val);
    const s = p.toString();
    return s ? `/vendedor/clientes?${s}` : '/vendedor/clientes';
  };

  return (
    <>
      <CabecalhoVendedor
        titulo="Clientes"
        acao={
          pode(sessao, 'clientes.editar') ? (
            <Link href="/vendedor/clientes/novo" className={botaoPrimario}>
              Novo cliente
            </Link>
          ) : null
        }
      />

      <Suspense>
        <BuscaViva
          param="q"
          placeholder="Código, CNPJ/CPF, nome fantasia, razão social ou cidade"
        />
      </Suspense>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {FILTROS.map((x) => (
            <Pilula key={x.valor} href={qs({ f: x.valor })} ativo={f === x.valor}>
              {x.label}
            </Pilula>
          ))}
        </div>
        <div className="flex items-center gap-2 text-[12.5px] text-muted">
          Ordenar:
          {ORDENS.map((x) => (
            <Link
              key={x.valor}
              href={qs({ o: x.valor })}
              className={o === x.valor ? 'font-extrabold text-accent' : 'font-semibold hover:text-ink'}
            >
              {x.label}
            </Link>
          ))}
        </div>
      </div>

      <p className="mb-3 text-[12.5px] text-muted">
        {termo ? `Resultado da busca por "${termo}"` : 'Sua carteira'} ·{' '}
        {total.toLocaleString('pt-BR')} {total === 1 ? 'cliente' : 'clientes'}
        {totalPaginas > 1 ? ` · Página ${pagina} de ${totalPaginas.toLocaleString('pt-BR')}` : null}
        {termo ? (
          <>
            {' · '}
            <Link href={qs({ q: '' })} className="font-bold text-accent">
              voltar à carteira
            </Link>
          </>
        ) : null}
      </p>

      {erro ? (
        <Erro>{erro}</Erro>
      ) : lista.length === 0 ? (
        <EmptyState
          title="Nenhum cliente"
          description={termo ? 'Nada encontrado com esse termo.' : 'Sua carteira está vazia.'}
          icon={<Users size={36} />}
        />
      ) : (
        <ul className="overflow-hidden rounded-card border border-line bg-card">
          {lista.map((c) => (
            <li
              key={c.codparc}
              className="flex flex-wrap items-center gap-3 border-t border-line-soft px-4 py-3 first:border-t-0 hover:bg-warm-4"
            >
              <Link href={`/vendedor/clientes/${c.codparc}`} className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-[14.5px] font-extrabold text-ink">
                    {c.nomeparc ?? c.razaosocial}
                  </span>
                  <Etiqueta tom={c.ativo === false ? 'off' : 'ok'}>
                    {c.ativo === false ? 'Inativo' : 'Ativo'}
                  </Etiqueta>
                  <Etiqueta>{c.tippessoa === 'F' ? 'PF' : 'PJ'}</Etiqueta>
                </span>
                <span className="mt-0.5 block truncate text-[12.5px] text-muted">
                  <span className="font-mono">#{c.codparc}</span> · {documentoFormatado(c.cgc_cpf)}
                  {c.telefone ? ` · ${c.telefone}` : ''}
                </span>
              </Link>
              <BotaoAtender codparc={c.codparc} destino="/vendedor/pdv" />
            </li>
          ))}
        </ul>
      )}

      {!erro && (pagina > 1 || pagina < totalPaginas) ? (
        <nav className="mt-4 flex items-center justify-between gap-3">
          {pagina > 1 ? (
            <Link href={qs({ pagina: String(pagina - 1) })} className={botaoSecundario}>
              ← Anterior
            </Link>
          ) : (
            <span />
          )}
          <span className="text-[13px] font-semibold text-muted">
            Página {pagina} de {totalPaginas.toLocaleString('pt-BR')}
          </span>
          {pagina < totalPaginas ? (
            <Link href={qs({ pagina: String(pagina + 1) })} className={botaoSecundario}>
              Próxima →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}

function Pilula({ href, ativo, children }: { href: string; ativo: boolean; children: string }) {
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

function Etiqueta({ children, tom }: { children: string; tom?: 'ok' | 'off' }) {
  const cor =
    tom === 'ok'
      ? 'bg-success/10 text-success'
      : tom === 'off'
        ? 'bg-danger-soft text-danger'
        : 'bg-warm-2 text-ink-2';
  return (
    <span className={`rounded-pill px-2 py-0.5 text-[10.5px] font-extrabold ${cor}`}>{children}</span>
  );
}
