import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  MagnifyingGlass,
  Package,
  ShoppingCartSimple,
  UserPlus,
  Users,
} from '@phosphor-icons/react/dist/ssr';
import { requireVendedor } from '@/features/auth/session';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import { formatBRL } from '@/lib/api/money';
import type { MetaVendedor, ResumoVendedor } from '@/lib/api/types';
import { CabecalhoVendedor, Cartao, Erro, Linha, dataBr } from './_vendedor/ui';

export const metadata: Metadata = { title: 'Área do vendedor' };

/** Início do vendedor: meta, relatório do mês e atalhos. */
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

      <div className="mb-6 grid gap-4 loja:grid-cols-[1.4fr_1fr]">
        <ResumoMeta meta={meta} />
        <Relatorio meta={meta} />
      </div>

      <h2 className="mb-3 text-[15px] font-extrabold text-ink">Atalhos</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 loja:grid-cols-5">
        <Atalho href="/vendedor/pdv" icone={<ShoppingCartSimple size={22} />}>
          Novo pedido
        </Atalho>
        <Atalho href="/vendedor/clientes" icone={<Users size={22} />}>
          Clientes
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
      <Linha
        rotulo="Pedidos hoje"
        valor={`${meta?.pedidos_hoje ?? 0} · ${formatBRL(meta?.pedidos_hoje_valor ?? 0)}`}
      />
      <Linha
        rotulo="Pedidos no mês"
        valor={`${meta?.pedidos_mes ?? 0} · ${formatBRL(meta?.pedidos_mes_valor ?? 0)}`}
      />
      <Linha rotulo="Venda hoje (faturada)" valor={formatBRL(meta?.venda_dia ?? 0)} />
      <Linha rotulo="Meta do dia" valor={formatBRL(meta?.meta_dia ?? 0)} />
      <Linha rotulo="Venda no mês (faturada)" valor={formatBRL(meta?.venda_mes ?? 0)} />
      <Linha rotulo="A faturar (liberados)" valor={formatBRL(meta?.pedidos_faturar ?? 0)} />
      <Linha rotulo="Devoluções no mês" valor={formatBRL(meta?.devolucao_mes ?? 0)} />
      {meta?.excedente_mes != null ? (
        <Linha rotulo="Donos MC" valor={formatBRL(meta.excedente_mes)} />
      ) : null}
      <Linha rotulo="Dias úteis restantes" valor={String(meta?.dias_restantes ?? 0)} />
      <p className="mt-2 text-[11.5px] leading-snug text-muted">
        Regra do ERP: pedido entra em &quot;a faturar&quot; quando é liberado, e em
        &quot;venda&quot; quando a nota é emitida.
      </p>
    </Cartao>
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
