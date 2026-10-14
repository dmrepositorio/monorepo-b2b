import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CalendarBlank } from '@phosphor-icons/react/dist/ssr';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import type { Visita } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { CabecalhoVendedor, Erro, botaoPrimario } from '../_vendedor/ui';
import { AcoesVisita } from './_visitas/acoes';

export const metadata: Metadata = { title: 'Visitas' };

const STATUS = [
  { valor: '', label: 'Todas' },
  { valor: 'scheduled', label: 'Agendadas' },
  { valor: 'done', label: 'Realizadas' },
  { valor: 'canceled', label: 'Canceladas' },
] as const;

const ROTULO_STATUS: Record<string, string> = {
  scheduled: 'Agendada',
  done: 'Realizada',
  canceled: 'Cancelada',
};

/** Agenda do vendedor (check-in fica só no app). */
export default async function VisitasPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'agenda.ver')) redirect('/vendedor');
  const { status = '' } = await searchParams;
  const podeEditar = pode(sessao, 'agenda.editar');

  let visitas: Visita[] = [];
  let erro: string | null = null;
  try {
    const qs = new URLSearchParams({ seller_id: String(sessao.codvend) });
    if (status) qs.set('status', status);
    visitas = await apiServer<Visita[]>(`/visits?${qs}`);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) redirect('/sair');
    erro = err instanceof Error ? err.message : 'Não foi possível carregar a agenda.';
  }

  return (
    <>
      <CabecalhoVendedor
        titulo="Visitas"
        acao={
          podeEditar ? (
            <Link href="/vendedor/visitas/nova" className={botaoPrimario}>
              Agendar visita
            </Link>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        {STATUS.map((s) => (
          <Link
            key={s.valor}
            href={s.valor ? `/vendedor/visitas?status=${s.valor}` : '/vendedor/visitas'}
            className={`inline-flex h-control-row items-center rounded-pill px-4 text-[12.5px] font-extrabold tracking-[.06em] transition-colors ${
              status === s.valor
                ? 'bg-accent text-white'
                : 'border border-line-strong bg-card text-ink-2 hover:border-disabled'
            }`}
          >
            {s.label}
          </Link>
        ))}
      </div>

      {erro ? (
        <Erro>{erro}</Erro>
      ) : visitas.length === 0 ? (
        <EmptyState
          title="Nenhuma visita"
          description="As visitas agendadas aparecem aqui."
          icon={<CalendarBlank size={36} />}
        />
      ) : (
        <ul className="overflow-hidden rounded-card border border-line bg-card">
          {visitas.map((v) => (
            <li
              key={v.id}
              className="flex flex-wrap items-center gap-3 border-t border-line-soft px-4 py-3 first:border-t-0"
            >
              <div className="w-[92px] shrink-0 text-center">
                <span className="block font-mono text-[13px] font-bold text-ink">{dia(v.scheduled_at)}</span>
                <span className="block text-[12px] text-muted">{hora(v.scheduled_at)}</span>
              </div>
              <div className="min-w-0 flex-1">
                <span
                  className={`block truncate text-[14.5px] font-extrabold ${
                    v.status === 'canceled' ? 'text-muted line-through' : 'text-ink'
                  }`}
                >
                  {v.customer_name}
                </span>
                <span className="block truncate text-[12.5px] text-muted">
                  {v.codparc ? (
                    <Link href={`/vendedor/clientes/${v.codparc}`} className="font-mono hover:text-accent">
                      #{v.codparc}
                    </Link>
                  ) : (
                    'Prospect sem cadastro'
                  )}
                  {v.phone ? ` · ${v.phone}` : ''}
                  {v.notes ? ` · ${v.notes}` : ''}
                </span>
              </div>
              <span className={`rounded-pill px-2.5 py-1 text-[11px] font-extrabold ${corStatus(v.status)}`}>
                {ROTULO_STATUS[v.status] ?? v.status}
              </span>
              {podeEditar ? (
                <AcoesVisita visita={v} podeCadastrar={pode(sessao, 'clientes.editar')} />
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function corStatus(status: string) {
  if (status === 'done') return 'bg-success/10 text-success';
  if (status === 'canceled') return 'bg-warm-2 text-muted';
  return 'bg-accent-soft text-accent-ink';
}

const TZ = 'America/Sao_Paulo';
function dia(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: '2-digit' });
}
function hora(iso: string) {
  return new Date(iso).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
}
