import { formatBRL } from '@/lib/api/money';
import type { MetaVendedor, ResumoVendedor } from '@/lib/api/types';
import { ApiRequestError } from '@/lib/api/unwrap';

/** Fuso da Social Distribuidora: evita virar o mês antes da meia-noite de Brasília. */
export const FUSO_SOCIAL = 'America/Sao_Paulo';

export const ERRO_PADRAO_RELATORIO = 'Não foi possível carregar os relatórios.';

const NOMES_MESES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

export type OpcaoMes = {
  /** Valor enviado para a API (`AAAA-MM`). */
  valor: string;
  /** Rótulo legível em português (`Dezembro de 2026`). */
  rotulo: string;
  /** Verdadeiro apenas para o mês corrente. */
  atual: boolean;
};

const PADRAO_ANO_MES = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function ehFormatoAnoMes(valor: string): boolean {
  return PADRAO_ANO_MES.test(valor);
}

export function formatarAnoMes(ano: number, mes: number): string {
  return `${ano}-${String(mes).padStart(2, '0')}`;
}

export function anoMesAtual(agora: Date = new Date()): { ano: number; mes: number } {
  const iso = agora.toLocaleDateString('sv-SE', { timeZone: FUSO_SOCIAL });
  const [anoStr, mesStr] = iso.split('-');
  return { ano: Number(anoStr), mes: Number(mesStr) };
}

/**
 * Últimos 12 meses (mês corrente + 11 anteriores), do mais recente ao mais antigo.
 * Usa aritmética inteira de meses para não sofrer com fuso ou fim de mês (dia 31).
 */
export function ultimosDozeMeses(agora: Date = new Date()): OpcaoMes[] {
  const { ano, mes } = anoMesAtual(agora);
  const base = ano * 12 + (mes - 1);
  const opcoes: OpcaoMes[] = [];

  for (let i = 0; i < 12; i += 1) {
    const total = base - i;
    const y = Math.floor(total / 12);
    const m = (total % 12) + 1;
    opcoes.push({
      valor: formatarAnoMes(y, m),
      rotulo: `${NOMES_MESES[m - 1]} de ${y}`,
      atual: i === 0,
    });
  }

  return opcoes;
}

export function rotuloMes(valor: string, opcoes: OpcaoMes[]): string {
  const encontrada = opcoes.find((o) => o.valor === valor);
  if (encontrada) return encontrada.rotulo;

  const match = PADRAO_ANO_MES.exec(valor);
  if (!match) return valor;

  const ano = Number(match[1]);
  const mes = Number(match[2]);
  return `${NOMES_MESES[mes - 1]} de ${ano}`;
}

function temMovimentacaoNoMes(meta: MetaVendedor): boolean {
  const numeros = [
    meta.meta_mes,
    meta.realizado_mes,
    meta.venda_mes,
    meta.pedidos_faturar,
    meta.devolucao_mes,
    meta.excedente_mes,
    meta.meta_dia,
    meta.venda_dia,
    meta.pedidos_hoje,
    meta.pedidos_hoje_valor,
    meta.pedidos_mes,
    meta.pedidos_mes_valor,
  ];
  return numeros.some((n) => typeof n === 'number' && !Number.isNaN(n) && n !== 0);
}

/**
 * Mês sem dados: `meta` ausente ou `tem_meta=false` sem movimentação registrada no mês.
 * Quando há vendas/pedidos mesmo sem meta cadastrada no ERP, o relatório continua visível
 * (alinhado ao comportamento do app mobile).
 */
export function mesSemDados(
  resumo: Pick<ResumoVendedor, 'visitas_agendadas'> & { meta?: MetaVendedor | null },
): boolean {
  const meta = resumo.meta;
  if (!meta) return true;
  if (meta.tem_meta) return false;
  return !temMovimentacaoNoMes(meta);
}

export type CalculoMeta = {
  temMeta: boolean;
  metaValor: number;
  realizado: number;
  percentual: number | null;
  progressoPct: number;
  falta: number | null;
};

export function calcularResumoMeta(meta: MetaVendedor): CalculoMeta {
  const metaValor = meta.meta_mes ?? 0;
  const temMeta = Boolean(meta.tem_meta && metaValor > 0);
  const realizado =
    meta.realizado_mes ??
    (meta.venda_mes ?? 0) + (meta.pedidos_faturar ?? 0) - (meta.devolucao_mes ?? 0);

  if (!temMeta) {
    return {
      temMeta: false,
      metaValor: 0,
      realizado,
      percentual: null,
      progressoPct: 0,
      falta: null,
    };
  }

  const percentual = meta.percentual ?? (realizado / metaValor) * 100;
  const progressoPct = Math.min(Math.max((realizado / metaValor) * 100, 0), 100);
  const falta =
    meta.falta !== undefined && meta.falta !== null
      ? meta.falta
      : Math.max(metaValor - realizado, 0);

  return {
    temMeta: true,
    metaValor,
    realizado,
    percentual,
    progressoPct,
    falta,
  };
}

export function formatarPercentual(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function ehNumeroValido(valor: number | null | undefined): valor is number {
  return typeof valor === 'number' && Number.isFinite(valor);
}

export function moedaOuTraco(valor: number | null | undefined): string {
  return ehNumeroValido(valor) ? formatBRL(valor) : '—';
}

/**
 * Formata quantidade e valor de pedidos. Quando um dos lados vem `null`/`undefined`,
 * exibe "—" naquele lado em vez de transformar ausência em 0.
 */
export function formatarPedidos(
  qtd: number | null | undefined,
  valor: number | null | undefined,
): string {
  const temQtd = ehNumeroValido(qtd);
  const temValor = ehNumeroValido(valor);
  if (!temQtd && !temValor) return '—';
  const qtdTexto = temQtd ? String(qtd) : '—';
  const valorTexto = temValor ? formatBRL(valor) : '—';
  return `${qtdTexto} · ${valorTexto}`;
}

/**
 * Em mês fechado a API conta visitas agendadas + concluídas do mês inteiro;
 * no mês corrente conta só as agendadas daqui para frente.
 */
export function rotuloVisitas(mesEhAtual: boolean): string {
  return mesEhAtual ? 'Visitas agendadas' : 'Visitas no mês';
}

function dataIsoBr(iso: string): string {
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return dia && mes && ano ? `${dia}/${mes}/${ano}` : iso;
}

/**
 * Em mês fechado a API devolve `datamov` no último dia do mês consultado;
 * não exibe "Atualizado em ..." para evitar parecer carga de hoje.
 * No mês corrente mantém a mesma regra do app e da home do vendedor.
 */
export function textoAtualizacao(
  meta: Pick<MetaVendedor, 'datamov' | 'atualizado_em'>,
  mesEhAtual: boolean,
  agora: Date = new Date(),
): string {
  if (!mesEhAtual) return 'Mês fechado';

  const hoje = agora.toLocaleDateString('sv-SE', {
    timeZone: FUSO_SOCIAL,
  });
  if (meta.datamov && meta.datamov.slice(0, 10) !== hoje) {
    return `Atualizado em ${dataIsoBr(meta.datamov)}`;
  }
  if (meta.atualizado_em) {
    const dataAtualizado = meta.atualizado_em.slice(0, 10);
    const hora = meta.atualizado_em.slice(11, 16);
    if (dataAtualizado === hoje && hora) {
      return `Atualizado hoje, ${hora}`;
    }
    if (dataAtualizado) {
      return `Atualizado em ${dataIsoBr(dataAtualizado)}`;
    }
  }
  return '';
}

export type LinhaDetalhamento = {
  rotulo: string;
  valor: string;
};

/** "Donos MC" só existe no ERP da Social: pela API Gateway vem null e a linha some. */
function linhaDonosMc(meta: MetaVendedor): LinhaDetalhamento[] {
  return meta.excedente_mes != null
    ? [{ rotulo: 'Donos MC', valor: moedaOuTraco(meta.excedente_mes) }]
    : [];
}

/**
 * Monta as linhas do cartão "Detalhamento".
 * Em mês fechado (`!mesEhAtual`), a API devolve 0 literal para os campos diários
 * e `datamov` no último dia do mês; escondemos essas linhas para nunca exibir zero falso.
 */
export function linhasDetalhamento(
  meta: MetaVendedor,
  mesEhAtual: boolean,
): LinhaDetalhamento[] {
  const pedidosMes = formatarPedidos(meta.pedidos_mes, meta.pedidos_mes_valor);

  if (!mesEhAtual) {
    return [
      { rotulo: 'Pedidos no mês', valor: pedidosMes },
      { rotulo: 'Venda no mês (faturada)', valor: moedaOuTraco(meta.venda_mes) },
      { rotulo: 'Devoluções no mês', valor: moedaOuTraco(meta.devolucao_mes) },
      ...linhaDonosMc(meta),
    ];
  }

  const linhas: LinhaDetalhamento[] = [
    {
      rotulo: 'Pedidos hoje',
      valor: formatarPedidos(meta.pedidos_hoje, meta.pedidos_hoje_valor),
    },
    { rotulo: 'Pedidos no mês', valor: pedidosMes },
    { rotulo: 'Venda hoje (faturada)', valor: moedaOuTraco(meta.venda_dia) },
    { rotulo: 'Meta do dia', valor: moedaOuTraco(meta.meta_dia) },
    { rotulo: 'Venda no mês (faturada)', valor: moedaOuTraco(meta.venda_mes) },
    { rotulo: 'A faturar (liberados)', valor: moedaOuTraco(meta.pedidos_faturar) },
    { rotulo: 'Devoluções no mês', valor: moedaOuTraco(meta.devolucao_mes) },
    ...linhaDonosMc(meta),
  ];

  if (
    meta.dias_restantes !== undefined &&
    meta.dias_restantes !== null &&
    meta.dias_restantes > 0
  ) {
    linhas.push({
      rotulo: 'Dias úteis restantes',
      valor: String(meta.dias_restantes),
    });
  }

  if (meta.datamov) {
    linhas.push({
      rotulo: 'Carga ERP',
      valor: dataIsoBr(meta.datamov),
    });
  }

  return linhas;
}

/**
 * Exibe a mensagem da API apenas quando o erro é `ApiRequestError`.
 * Falhas de rede/execução (ex.: `fetch failed`) usam o texto padrão da tela.
 */
export function mensagemErroRelatorio(err: unknown): string {
  if (err instanceof ApiRequestError && err.message.trim()) {
    return err.message;
  }
  return ERRO_PADRAO_RELATORIO;
}
