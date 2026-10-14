import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { MagnifyingGlass, Users } from '@phosphor-icons/react/dist/ssr';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import type { ClienteSessao } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { BotaoAtender } from '../_vendedor/atendimento';
import {
  CabecalhoVendedor,
  Erro,
  botaoPrimario,
  campo,
  documentoFormatado,
} from '../_vendedor/ui';

export const metadata: Metadata = { title: 'Clientes' };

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

type Busca = { q?: string; f?: string; o?: string };

/**
 * Carteira do vendedor. Sem termo, lista a carteira (`/customers/seller`);
 * com termo, busca em toda a base por código, CNPJ/CPF ou razão social —
 * igual ao app. Filtro e ordem são locais, na query string.
 */
export default async function ClientesPage({
  searchParams,
}: {
  searchParams: Promise<Busca>;
}) {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'clientes.ver')) redirect('/vendedor');
  const { q = '', f = '', o = '' } = await searchParams;
  const termo = q.trim();

  let clientes: ClienteSessao[] = [];
  let erro: string | null = null;
  try {
    clientes = termo
      ? await apiServer<ClienteSessao[]>(`/customers?search=${encodeURIComponent(termo)}`)
      : await apiServer<ClienteSessao[]>(`/customers/seller/${sessao.codvend}`);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) redirect('/sair');
    // A busca devolve 404 quando nada bate: é lista vazia, não erro.
    if (!(err instanceof ApiRequestError && err.status === 404)) {
      erro = err instanceof Error ? err.message : 'Não foi possível listar os clientes.';
    }
  }

  const lista = ordenar(filtrar(clientes, f), o);
  const qs = (mudar: Partial<Busca>) => {
    const p = new URLSearchParams();
    const v = { q: termo, f, o, ...mudar };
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

      <form action="/vendedor/clientes" className="mb-4 flex gap-2">
        <div className="relative flex-1">
          <MagnifyingGlass
            size={18}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            name="q"
            defaultValue={termo}
            placeholder="Código, CNPJ/CPF ou razão social"
            className={`${campo} pl-10`}
          />
        </div>
        {f ? <input type="hidden" name="f" value={f} /> : null}
        {o ? <input type="hidden" name="o" value={o} /> : null}
        <button type="submit" className={`${botaoPrimario} h-control`}>
          Buscar
        </button>
      </form>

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
        {termo ? `Resultado da busca por "${termo}"` : 'Sua carteira'} · {lista.length}{' '}
        {lista.length === 1 ? 'cliente' : 'clientes'}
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
              <BotaoAtender codparc={c.codparc} destino="/busca" />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function filtrar(lista: ClienteSessao[], f: string) {
  switch (f) {
    case 'ativos':
      return lista.filter((c) => c.ativo !== false);
    case 'inativos':
      return lista.filter((c) => c.ativo === false);
    case 'pj':
      return lista.filter((c) => c.tippessoa !== 'F');
    case 'pf':
      return lista.filter((c) => c.tippessoa === 'F');
    case 'email':
      return lista.filter((c) => !!c.email?.trim());
    default:
      return lista;
  }
}

function ordenar(lista: ClienteSessao[], o: string) {
  const nome = (c: ClienteSessao) => (c.nomeparc ?? c.razaosocial ?? '').toLocaleLowerCase('pt-BR');
  const copia = [...lista];
  if (o === 'cod') return copia.sort((a, b) => a.codparc - b.codparc);
  copia.sort((a, b) => nome(a).localeCompare(nome(b), 'pt-BR'));
  return o === 'za' ? copia.reverse() : copia;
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
