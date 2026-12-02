import type { MetaVendedor, ResumoVendedor } from '@/lib/api/types';

/** Fuso da Social Distribuidora: evita virar o mês antes da meia-noite de Brasília. */
export const FUSO_SOCIAL = 'America/Sao_Paulo';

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
