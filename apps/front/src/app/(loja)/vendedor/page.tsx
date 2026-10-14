import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  CalendarCheck,
  Package,
  ShoppingCartSimple,
  UserPlus,
  Users,
  MagnifyingGlass,
} from '@phosphor-icons/react/dist/ssr';
import { requireVendedor } from '@/features/auth/session';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import { formatBRL } from '@/lib/api/money';
import type { MetaVendedor, ResumoVendedor } from '@/lib/api/types';
import { CabecalhoVendedor, Cartao, Erro, Linha, dataBr } from './_vendedor/ui';

export const metadata: Metadata = { title: 'Área do vendedor' };

/** Início do vendedor: a home do app (meta, visitas, pendências, relatório). */
export default async function PainelVendedorPage() {
  const sessao = await requireVendedor();

  let resumo: ResumoVendedor | null = null;
  let erro: string | null = null;
  try {
    resumo = await apiServer<ResumoVendedor>(
      `/dashboard/seller?seller_id=${sessao.codvend}`,
    );
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) redirect('/sair');
    erro = err instanceof Error ? err.message : 'Não foi possível carregar o resumo.';
  }

  const nome = (sessao.nomeusucplt || sessao.nomeusu || '').split(' ')[0];
  const meta = resumo?.meta;

  return (
    <>
      <CabecalhoVendedor
        rotulo={`OLÁ${nome ? `, ${nome.toUpperCase()}` : ''}`}
        titulo="Início"
      />

      {erro ? <div className="mb-5"><Erro>{erro}</Erro></div> : null}

      <div className="mb-5 grid gap-4 loja:grid-cols-[1.4fr_1fr]">
        <ResumoMeta meta={meta} />
        <div className="grid grid-cols-2 gap-4">
          <Kpi
            rotulo="Meta do mês"
            valor={meta?.tem_meta && meta.meta_mes != null ? formatBRL(meta.meta_mes) : '—'}
          />
          <Link href="/vendedor/visitas" className="contents">
            <Kpi
              rotulo="Próximas visitas"
              valor={String(resumo?.visitas_agendadas ?? 0)}
              link
            />
          </Link>
        </div>
      </div>

      <h2 className="mb-3 text-[15px] font-extrabold text-ink">Atalhos</h2>
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 loja:grid-cols-5">
        <Atalho href="/vendedor/clientes" icone={<ShoppingCartSimple size={22} />}>
          Novo pedido
        </Atalho>
        <Atalho href="/vendedor/visitas/nova" icone={<CalendarCheck size={22} />}>
          Nova visita
        </Atalho>
        <Atalho href="/vendedor/clientes/novo" icone={<UserPlus size={22} />}>
          Novo cliente
        </Atalho>
        <Atalho href="/busca" icone={<MagnifyingGlass size={22} />}>
          Produtos
        </Atalho>
        <Atalho href="/vendedor/pedidos" icone={<Package size={22} />}>
          Pedidos
        </Atalho>
      </div>

      <div className="grid gap-4 loja:grid-cols-2">
        <Cartao
          titulo="Follow-ups pendentes"
          acao={
            <Link href="/vendedor/visitas" className="text-[13px] font-bold text-accent">
              Ver agenda
            </Link>
          }
        >
          {resumo?.followups_pendentes.length ? (
            <ul>
              {resumo.followups_pendentes.map((f) => (
                <li key={f.visit_id ?? f.title} className="border-t border-line-soft first:border-t-0">
                  <Link
                    href={f.visit_id ? `/vendedor/visitas/${f.visit_id}` : '/vendedor/visitas'}
                    className="flex items-center justify-between gap-3 py-2.5 hover:text-accent"
                  >
                    <span className="truncate text-[14px] font-semibold text-ink">{f.title}</span>
                    <span
                      className={`shrink-0 text-[12.5px] ${
                        f.subtitle.startsWith('Atrasad') ? 'font-bold text-danger' : 'text-muted'
                      }`}
                    >
                      {f.subtitle}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13.5px] text-muted">Nenhuma visita agendada.</p>
          )}
        </Cartao>

        <Relatorio meta={meta} />
      </div>

      <div className="mt-4">
        <Cartao titulo="Clientes sem visita há mais de 30 dias">
          {resumo?.checkups_pendentes.length ? (
            <ul>
              {resumo.checkups_pendentes.map((c) => (
                <li key={c.codparc ?? c.title} className="border-t border-line-soft first:border-t-0">
                  <Link
                    href={c.codparc ? `/vendedor/clientes/${c.codparc}` : '/vendedor/clientes'}
                    className="flex items-center justify-between gap-3 py-2.5 hover:text-accent"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Users size={16} className="shrink-0 text-muted" />
                      <span className="truncate text-[14px] font-semibold text-ink">{c.title}</span>
                    </span>
                    <span className="shrink-0 text-[12.5px] text-muted">{c.subtitle}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13.5px] text-muted">Nenhum cliente pendente.</p>
          )}
        </Cartao>
      </div>
    </>
  );
}

function ResumoMeta({ meta }: { meta: MetaVendedor | undefined }) {
  // Sem meta cadastrada o realizado ainda vale: venda + a faturar - devolução.
  const temMeta = !!meta?.tem_meta && !!meta.meta_mes;
  const realizado =
    meta?.realizado_mes ??
    (meta?.venda_mes ?? 0) + (meta?.pedidos_faturar ?? 0) - (meta?.devolucao_mes ?? 0);
  const pct = temMeta ? Math.min(Math.max(meta?.percentual ?? 0, 0), 100) : 0;

  return (
    <Cartao titulo="Meta do mês">
      <p className="text-[13px] text-muted">Realizado</p>
      <p className="text-[28px] font-extrabold tracking-[-.01em] text-ink">
        {formatBRL(realizado)}
        <span className="ml-2 text-[14px] font-semibold text-muted">
          {temMeta ? `de ${formatBRL(meta!.meta_mes!)}` : 'sem meta cadastrada'}
        </span>
      </p>
      <div className="mt-3 h-2.5 overflow-hidden rounded-pill bg-warm-2">
        <div className="h-full rounded-pill bg-accent" style={{ width: `${pct}%` }} />
      </div>
      {temMeta ? (
        <div className="mt-2 flex justify-between text-[12.5px] text-muted">
          <span>{meta?.percentual ?? 0}% da meta</span>
          <span>
            Falta <strong className="text-ink">{formatBRL(meta?.falta ?? 0)}</strong>
          </span>
        </div>
      ) : null}
      {meta ? <p className="mt-2 text-[12px] text-muted">{atualizado(meta)}</p> : null}
    </Cartao>
  );
}

/** Mesma regra do app: avisa quando a carga do ERP não é de hoje. */
function atualizado(meta: MetaVendedor): string {
  const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  if (meta.datamov && meta.datamov.slice(0, 10) !== hoje) {
    return `Atualizado em ${dataBr(meta.datamov).slice(0, 5)}`;
  }
  // Hora do ERP, sem fuso: lida como texto para não deslocar 3h.
  if (meta.atualizado_em) return `Atualizado hoje, ${meta.atualizado_em.slice(11, 16)}`;
  return '';
}

function Relatorio({ meta }: { meta: MetaVendedor | undefined }) {
  return (
    <Cartao titulo="Relatório do mês">
      <Linha rotulo="Venda hoje" valor={formatBRL(meta?.venda_dia ?? 0)} />
      <Linha rotulo="Meta do dia" valor={formatBRL(meta?.meta_dia ?? 0)} />
      <Linha rotulo="Venda no mês" valor={formatBRL(meta?.venda_mes ?? 0)} />
      <Linha rotulo="Pedidos a faturar" valor={formatBRL(meta?.pedidos_faturar ?? 0)} />
      <Linha rotulo="Devoluções no mês" valor={formatBRL(meta?.devolucao_mes ?? 0)} />
      <Linha rotulo="Dias restantes" valor={String(meta?.dias_restantes ?? 0)} />
      <Linha rotulo="Carga ERP" valor={dataBr(meta?.datamov)} />
    </Cartao>
  );
}

function Kpi({ rotulo, valor, link }: { rotulo: string; valor: string; link?: boolean }) {
  return (
    <div
      className={`flex flex-col justify-between rounded-card border border-line bg-card p-5 ${
        link ? 'transition-colors hover:bg-warm-4' : ''
      }`}
    >
      <span className="text-[12.5px] font-bold text-muted">{rotulo}</span>
      <span className="mt-2 text-[22px] font-extrabold text-ink">{valor}</span>
    </div>
  );
}

function Atalho({
  href,
  icone,
  children,
}: {
  href: string;
  icone: React.ReactNode;
  children: string;
}) {
  return (
    <Link
      href={href}
      className="flex flex-col items-start gap-2 rounded-card border border-line bg-card p-4 text-[13.5px] font-extrabold text-ink transition-colors hover:border-accent hover:text-accent"
    >
      <span className="text-accent">{icone}</span>
      {children}
    </Link>
  );
}
