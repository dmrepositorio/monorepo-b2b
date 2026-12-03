import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CalendarCheck, ChartBar, WarningCircle } from '@phosphor-icons/react/dist/ssr';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import { formatBRL } from '@/lib/api/money';
import type { MetaVendedor, ResumoVendedor } from '@/lib/api/types';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  CabecalhoVendedor,
  Cartao,
  Linha,
  botaoSecundario,
} from '../_vendedor/ui';
import { BotaoTentarNovamente } from './_relatorios/botao-tentar-novamente';
import {
  ERRO_PADRAO_RELATORIO,
  calcularResumoMeta,
  formatarPercentual,
  linhasDetalhamento,
  mensagemErroRelatorio,
  mesSemDados,
  rotuloMes,
  rotuloVisitas,
  textoAtualizacao,
  ultimosDozeMeses,
} from './_relatorios/meses';
import { SeletorMes } from './_relatorios/seletor-mes';

export const metadata: Metadata = { title: 'Relatórios do vendedor' };

type ResumoVendedorResposta = Omit<ResumoVendedor, 'meta'> & {
  meta?: MetaVendedor | null;
};

/**
 * Relatórios do vendedor com filtro pelos últimos 12 meses (`?mes=AAAA-MM`).
 * Exibe os mesmos indicadores de meta e detalhamento do app mobile para o mês escolhido.
 */
export default async function RelatoriosVendedorPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string | string[] }>;
}) {
  const sessao = await requireVendedor();
  if (!pode(sessao, 'dashboard.ver')) redirect('/vendedor');

  const opcoes = ultimosDozeMeses();
  const mesAtual = opcoes[0].valor;
  const { mes: mesParam } = await searchParams;
  const mesSelecionado =
    (typeof mesParam === 'string' ? mesParam.trim() : '') || mesAtual;
  const mesEhAtual = mesSelecionado === mesAtual;
  const nomeMes = rotuloMes(mesSelecionado, opcoes);

  let resumo: ResumoVendedorResposta | null = null;
  let erro: string | null = null;

  if (!sessao.codvend) {
    erro = 'Sessão sem código de vendedor vinculado.';
  } else {
    try {
      const qs = new URLSearchParams({
        seller_id: String(sessao.codvend),
        mes: mesSelecionado,
      });
      resumo = await apiServer<ResumoVendedorResposta>(`/dashboard/seller?${qs}`);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) redirect('/sair');
      erro = mensagemErroRelatorio(err);
    }
  }

  return (
    <>
      <CabecalhoVendedor
        titulo="Relatórios"
        acao={<SeletorMes opcoes={opcoes} selecionado={mesSelecionado} />}
      />

      <p className="mb-5 text-[13.5px] text-muted">
        Desempenho de <strong className="font-bold text-ink">{nomeMes}</strong>
      </p>

      {erro || !resumo ? (
        <EstadoErro
          mensagem={erro ?? ERRO_PADRAO_RELATORIO}
          mesEhAtual={mesEhAtual}
        />
      ) : mesSemDados(resumo) ? (
        <Cartao>
          <EmptyState
            title={`Sem dados em ${nomeMes}`}
            description="Não há registros de meta ou vendas para este mês."
            icon={<ChartBar size={36} />}
            action={
              !mesEhAtual ? (
                <Link href="/vendedor/relatorios" className={botaoSecundario}>
                  Voltar ao mês atual
                </Link>
              ) : undefined
            }
          />
        </Cartao>
      ) : (
        <div className="grid gap-4 loja:grid-cols-[1.4fr_1fr]">
          <CartaoMeta
            meta={resumo.meta!}
            visitasAgendadas={resumo.visitas_agendadas ?? 0}
            mesEhAtual={mesEhAtual}
          />
          <CartaoDetalhes meta={resumo.meta!} mesEhAtual={mesEhAtual} />
        </div>
      )}
    </>
  );
}

function EstadoErro({
  mensagem,
  mesEhAtual,
}: {
  mensagem: string;
  mesEhAtual: boolean;
}) {
  return (
    <section
      role="alert"
      className="rounded-card border border-danger/30 bg-danger-soft p-6"
    >
      <div className="flex items-start gap-3">
        <WarningCircle
          size={24}
          className="mt-0.5 shrink-0 text-danger"
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-extrabold text-danger">
            Não foi possível carregar o relatório
          </h2>
          <p className="mt-1 text-[13.5px] font-medium text-ink-2">{mensagem}</p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <BotaoTentarNovamente />
            {!mesEhAtual ? (
              <Link href="/vendedor/relatorios" className={botaoSecundario}>
                Voltar ao mês atual
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

function CartaoMeta({
  meta,
  visitasAgendadas,
  mesEhAtual,
}: {
  meta: MetaVendedor;
  visitasAgendadas: number;
  mesEhAtual: boolean;
}) {
  const resumo = calcularResumoMeta(meta);
  const avisoAtualizacao = textoAtualizacao(meta, mesEhAtual);

  return (
    <Cartao titulo="Meta do mês">
      {resumo.temMeta ? (
        <>
          <p className="text-[13px] text-muted">Realizado</p>
          <p className="mt-0.5 text-[28px] font-extrabold tracking-[-.01em] text-accent">
            {formatBRL(resumo.realizado)}
          </p>
          <p className="mt-0.5 text-[13.5px] font-semibold text-muted">
            {`de ${formatBRL(resumo.metaValor)} · ${formatarPercentual(resumo.percentual ?? 0)}%`}
          </p>
          <div className="mt-3 h-2.5 overflow-hidden rounded-pill bg-accent-soft">
            <div
              className="h-full rounded-pill bg-accent transition-all"
              style={{ width: `${resumo.progressoPct}%` }}
            />
          </div>
          {resumo.falta !== null && resumo.falta > 0 ? (
            <p className="mt-2 text-[13px] text-muted">
              {mesEhAtual ? 'Faltam' : 'Faltaram'}{' '}
              <strong className="text-ink">{formatBRL(resumo.falta)}</strong>
            </p>
          ) : null}
        </>
      ) : (
        <>
          <p className="text-[13.5px] text-muted">
            Vendedor sem meta cadastrada no ERP.
          </p>
          <p className="mt-2 text-[13px] text-muted">Realizado no mês</p>
          <p className="mt-0.5 text-[26px] font-extrabold tracking-[-.01em] text-ink">
            {formatBRL(resumo.realizado)}
          </p>
        </>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <span className="inline-flex items-center gap-1.5 rounded-pill bg-accent-soft px-3 py-1.5 text-[12.5px] text-ink-2">
          <CalendarCheck size={15} className="text-accent" aria-hidden />
          <span>{rotuloVisitas(mesEhAtual)}:</span>
          <strong className="font-extrabold text-accent">
            {visitasAgendadas}
          </strong>
        </span>
      </div>

      {avisoAtualizacao ? (
        <p className="mt-3 text-[12px] text-muted">{avisoAtualizacao}</p>
      ) : null}
    </Cartao>
  );
}

function CartaoDetalhes({
  meta,
  mesEhAtual,
}: {
  meta: MetaVendedor;
  mesEhAtual: boolean;
}) {
  const linhas = linhasDetalhamento(meta, mesEhAtual);

  return (
    <Cartao titulo="Detalhamento">
      {linhas.map((linha) => (
        <Linha key={linha.rotulo} rotulo={linha.rotulo} valor={linha.valor} />
      ))}
      {mesEhAtual ? (
        <p className="mt-3 text-[11.5px] leading-snug text-muted">
          Regra do ERP: pedido entra em &quot;a faturar&quot; quando é liberado, e em
          &quot;venda&quot; quando a nota é emitida.
        </p>
      ) : null}
    </Cartao>
  );
}
