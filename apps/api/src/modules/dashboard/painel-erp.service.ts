import { Injectable, Logger } from '@nestjs/common';
import {
  ConsultaLR,
  LinhaLR,
  LoadRecordsService,
} from '../erp-gateway/load-records.service';
import { CabecalhoErp, PedidoErpService, isoDeBr } from '../order/pedido-erp.service';

/** Mês de referência do painel (`AAAA-MM`). */
export type PeriodoMes = { ano: number; mes: number };

/**
 * Movimento do vendedor num mês, lido do Sankhya (CabecalhoNota pelo
 * loadRecords da API Gateway), só com campos nativos.
 *
 * Realizado = vendas faturadas no mês − devoluções no mês + pedidos
 * confirmados ainda pendentes de faturar (últimos 30 dias). É a mesma conta
 * do painel da Social (FC_VALVEN, FC_VALDEV e FC_VALPED), que o ERP padrão
 * não tem. Pedido "a confirmar" (STATUSNOTA 'A') não entra.
 */
export type MovimentoVendedor = {
  /** Notas de venda (TIPMOV 'V') confirmadas no mês. */
  venda_mes: number;
  /** As mesmas, só de hoje (mês corrente). */
  venda_dia: number;
  /** Devoluções de venda (TIPMOV 'D') confirmadas no mês. */
  devolucao_mes: number;
  /**
   * Pedidos confirmados (P, 'L'), pendentes e ainda sem nota (sem TGFVAR), dos
   * últimos 30 dias. Zero em mês fechado.
   */
  pedidos_faturar: number;
  /** Pedidos digitados (qualquer status) hoje e no mês. */
  pedidos_hoje: number;
  pedidos_hoje_valor: number;
  pedidos_mes: number;
  pedidos_mes_valor: number;
  /** Quando foi lido do ERP (ms): com o cache, pode ser de até 2 minutos atrás. */
  lido_em: number;
};

/** Meta de um vendedor no mês (TGFMET). */
export type MetaErp = { codvend: number; valor: number };

export type ResumoClienteErp = {
  comprado_mes: number;
  pedidos_mes: number;
  pedidos_abertos: number;
  valor_aberto: number;
  limite_credito: number;
  ultima_compra: string | null;
  ultimos: CabecalhoErp[];
};

/** O painel abre a cada login: o mesmo número serve por este tempo. */
export const VALIDADE_PAINEL_MS = 2 * 60_000;
/** Janela da fila "a faturar", como na função da Social. */
const DIAS_A_FATURAR = 30;
/** Teto de páginas (50 notas cada) numa leitura do painel. */
const MAX_PAGINAS = 60;
/** Entradas guardadas no cache antes de limpar as vencidas. */
const MAX_CACHE = 500;
const FUSO = 'America/Sao_Paulo';

const num = (v: string | null | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** AAAA-MM-DD → DD/MM/AAAA, para o TO_DATE da expressão. */
const br = (iso: string) => {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
};

/** Hoje (AAAA-MM-DD) no fuso de Brasília. */
export function hojeBrasilia(agora = new Date()): string {
  return agora.toLocaleDateString('sv-SE', { timeZone: FUSO });
}

export function formatarMes(p: PeriodoMes): string {
  return `${String(p.ano).padStart(4, '0')}-${String(p.mes).padStart(2, '0')}`;
}

/** Primeiro dia do mês e o primeiro do seguinte (AAAA-MM-DD). */
export function limitesMes(p: PeriodoMes): { inicio: string; proximo: string } {
  const prox = p.mes === 12 ? { ano: p.ano + 1, mes: 1 } : { ano: p.ano, mes: p.mes + 1 };
  return { inicio: `${formatarMes(p)}-01`, proximo: `${formatarMes(prox)}-01` };
}

/** Data (AAAA-MM-DD) somada de `dias`, sem fuso. */
export function somarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/**
 * Dias úteis (segunda a sexta) depois de `hoje` até o fim do mês. Substitui a
 * FC_DIAS_UTEIS_VENDA_SOCIAL: não conhece feriados nem o calendário da empresa.
 */
export function diasUteisRestantes(hoje: string): number {
  const [a, m] = hoje.split('-').map(Number);
  const { proximo } = limitesMes({ ano: a, mes: m });
  let dias = 0;
  for (let d = somarDias(hoje, 1); d < proximo; d = somarDias(d, 1)) {
    const semana = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (semana !== 0 && semana !== 6) dias++;
  }
  return dias;
}

/**
 * Leituras do painel (vendedor e empresa) no Sankhya, com cache curto em
 * memória: o painel abre a cada login e as leituras do loadRecords vão uma
 * por vez na fila do Gateway.
 */
@Injectable()
export class PainelErpService {
  private readonly logger = new Logger(PainelErpService.name);
  private readonly cache = new Map<string, { vence: number; valor: Promise<unknown> }>();
  agora = () => Date.now();

  constructor(
    private readonly lr: LoadRecordsService,
    private readonly pedidos: PedidoErpService,
  ) {}

  /**
   * Movimento do vendedor no mês. `hoje` (AAAA-MM-DD, Brasília) só vale no
   * mês corrente: com ele entram a venda do dia, os pedidos de hoje e a fila
   * "a faturar"; sem ele (mês fechado) esses ficam zerados, como antes.
   */
  movimentoVendedor(
    codvend: number,
    periodo: PeriodoMes,
    hoje?: string,
  ): Promise<MovimentoVendedor> {
    return this.lembrar(`vend:${codvend}:${formatarMes(periodo)}:${hoje ?? ''}`, () =>
      this.lerMovimento(codvend, periodo, hoje),
    );
  }

  /**
   * Meta do vendedor no mês, cadastrada no Sankhya (TGFMET, entidade `Meta`):
   * soma do PREVREC das linhas do vendedor com DTREF dentro do mês. Null
   * quando nenhuma linha tem PREVREC maior que zero (vendedor sem meta).
   */
  metaVendedor(codvend: number, periodo: PeriodoMes): Promise<number | null> {
    return this.lembrar(`meta:${codvend}:${formatarMes(periodo)}`, async () => {
      const linhas = await this.lerMetas(periodo, codvend);
      return linhas.length ? linhas[0].valor : null;
    });
  }

  /** Metas do mês de todos os vendedores com PREVREC > 0, em ordem de código. */
  metasDoMes(periodo: PeriodoMes): Promise<MetaErp[]> {
    return this.lembrar(`metas:${formatarMes(periodo)}`, () => this.lerMetas(periodo));
  }

  /** Resumo da empresa no mês corrente e os 5 últimos pedidos. */
  resumoCliente(codparc: number, hoje: string): Promise<ResumoClienteErp> {
    return this.lembrar(`cli:${codparc}:${hoje}`, () => this.lerResumo(codparc, hoje));
  }

  private async lerMovimento(
    codvend: number,
    periodo: PeriodoMes,
    hoje?: string,
  ): Promise<MovimentoVendedor> {
    const { inicio, proximo } = limitesMes(periodo);
    const noMes = `this.DTNEG >= TO_DATE(?, 'DD/MM/YYYY') AND this.DTNEG < TO_DATE(?, 'DD/MM/YYYY')`;
    const vendedor = { valor: codvend, tipo: 'I' as const };
    const mes = [
      { valor: br(inicio), tipo: 'S' as const },
      { valor: br(proximo), tipo: 'S' as const },
    ];
    // Vendas e devoluções confirmadas do mês e os pedidos do mês (qualquer status).
    const linhas = await this.todas({
      entidade: 'CabecalhoNota',
      campos: 'NUNOTA,TIPMOV,DTNEG,VLRNOTA',
      expressao:
        `this.CODVEND = ? AND ${noMes} AND ` +
        `(this.TIPMOV = 'P' OR (this.TIPMOV IN ('V', 'D') AND this.STATUSNOTA = 'L'))`,
      parametros: [vendedor, ...mes],
      ordem: 'this.NUNOTA',
    });
    // Mês corrente: pedidos confirmados, pendentes e ainda não faturados (sem
    // TGFVAR), dos últimos 30 dias. O que já virou nota está na venda.
    const pendentes = hoje
      ? await this.todas({
          entidade: 'CabecalhoNota',
          campos: 'NUNOTA,VLRNOTA',
          expressao:
            `this.CODVEND = ? AND this.TIPMOV = 'P' AND this.STATUSNOTA = 'L'` +
            ` AND this.PENDENTE = 'S' AND this.DTNEG >= TO_DATE(?, 'DD/MM/YYYY')` +
            ` AND NOT EXISTS (SELECT 1 FROM TGFVAR VAR WHERE VAR.NUNOTAORIG = this.NUNOTA)`,
          parametros: [vendedor, { valor: br(somarDias(hoje, -DIAS_A_FATURAR)), tipo: 'S' }],
          ordem: 'this.NUNOTA',
        })
      : [];

    const m: MovimentoVendedor = {
      venda_mes: 0,
      venda_dia: 0,
      devolucao_mes: 0,
      pedidos_faturar: 0,
      pedidos_hoje: 0,
      pedidos_hoje_valor: 0,
      pedidos_mes: 0,
      pedidos_mes_valor: 0,
      lido_em: this.agora(),
    };
    for (const l of linhas) {
      const valor = num(l.VLRNOTA);
      const deHoje = !!hoje && isoDeBr(l.DTNEG) === hoje;
      if (l.TIPMOV === 'V') {
        m.venda_mes += valor;
        if (deHoje) m.venda_dia += valor;
      } else if (l.TIPMOV === 'D') {
        m.devolucao_mes += valor;
      } else if (l.TIPMOV === 'P') {
        m.pedidos_mes++;
        m.pedidos_mes_valor += valor;
        if (deHoje) {
          m.pedidos_hoje++;
          m.pedidos_hoje_valor += valor;
        }
      }
    }
    for (const l of pendentes) m.pedidos_faturar += num(l.VLRNOTA);
    return m;
  }

  private async lerResumo(codparc: number, hoje: string): Promise<ResumoClienteErp> {
    const inicio = `${hoje.slice(0, 7)}-01`;
    // Seguidas: a fila do Gateway faz uma por vez de qualquer jeito.
    const linhas = await this.todas({
      entidade: 'CabecalhoNota',
      campos: 'NUNOTA,STATUSNOTA,DTNEG,VLRNOTA',
      expressao: `this.TIPMOV = 'P' AND this.CODPARC = ? AND (this.DTNEG >= TO_DATE(?, 'DD/MM/YYYY') OR this.STATUSNOTA = 'A')`,
      parametros: [
        { valor: codparc, tipo: 'I' },
        { valor: br(inicio), tipo: 'S' },
      ],
      ordem: 'this.NUNOTA',
    });
    const parceiro = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: 'CODPARC,LIMCRED',
      expressao: 'this.CODPARC = ?',
      parametros: [{ valor: codparc, tipo: 'I' }],
      ordem: 'this.CODPARC',
    });
    const ultimos = await this.pedidos.listar({ codparc, limite: 5 });

    const r: ResumoClienteErp = {
      comprado_mes: 0,
      pedidos_mes: 0,
      pedidos_abertos: 0,
      valor_aberto: 0,
      limite_credito: num(parceiro?.LIMCRED),
      ultima_compra: ultimos[0]?.dtneg ?? null,
      ultimos,
    };
    for (const l of linhas) {
      const valor = num(l.VLRNOTA);
      const dia = isoDeBr(l.DTNEG);
      if (dia && dia >= inicio) {
        r.comprado_mes += valor;
        r.pedidos_mes++;
      }
      if (l.STATUSNOTA === 'A') {
        r.pedidos_abertos++;
        r.valor_aberto += valor;
      }
    }
    return r;
  }

  /**
   * Linhas da TGFMET no mês (DTREF é o 1º dia do mês na Social: CODMETA 1,
   * uma linha por vendedor e mês, CODEMP e CODPARC zerados), somadas por
   * vendedor. Só entram vendedores com alguma linha de PREVREC > 0.
   */
  private async lerMetas(periodo: PeriodoMes, codvend?: number): Promise<MetaErp[]> {
    const { inicio, proximo } = limitesMes(periodo);
    const linhas = await this.todas({
      entidade: 'Meta',
      campos: 'CODMETA,DTREF,CODVEND,PREVREC',
      expressao:
        (codvend ? 'this.CODVEND = ? AND ' : '') +
        `this.DTREF >= TO_DATE(?, 'DD/MM/YYYY') AND this.DTREF < TO_DATE(?, 'DD/MM/YYYY')`,
      parametros: [
        ...(codvend ? [{ valor: codvend, tipo: 'I' as const }] : []),
        { valor: br(inicio), tipo: 'S' },
        { valor: br(proximo), tipo: 'S' },
      ],
      ordem: 'this.CODVEND, this.CODMETA',
    });
    const soma = new Map<number, { valor: number; tem: boolean }>();
    for (const l of linhas) {
      const v = Number(l.CODVEND);
      if (!Number.isInteger(v) || v <= 0) continue;
      const prev = num(l.PREVREC);
      const atual = soma.get(v) ?? { valor: 0, tem: false };
      atual.valor += prev;
      atual.tem ||= prev > 0;
      soma.set(v, atual);
    }
    return [...soma]
      .filter(([, m]) => m.tem)
      .map(([v, m]) => ({ codvend: v, valor: Math.round(m.valor * 100) / 100 }))
      .sort((a, b) => a.codvend - b.codvend);
  }

  /** Todas as páginas de uma consulta, até o teto. */
  private async todas(c: ConsultaLR): Promise<LinhaLR[]> {
    const linhas: LinhaLR[] = [];
    for (let p = 0; p < MAX_PAGINAS; p++) {
      const r = await this.lr.pagina(c, p);
      linhas.push(...r.linhas);
      if (!r.temMais) return linhas;
    }
    this.logger.warn(
      `${c.entidade}: mais de ${MAX_PAGINAS * 50} registros no painel; o total ficou parcial.`,
    );
    return linhas;
  }

  /** Cache curto com a leitura em andamento compartilhada; erro não fica guardado. */
  private lembrar<T>(chave: string, ler: () => Promise<T>): Promise<T> {
    const agora = this.agora();
    const guardado = this.cache.get(chave);
    if (guardado && guardado.vence > agora) return guardado.valor as Promise<T>;
    if (this.cache.size >= MAX_CACHE) {
      for (const [k, v] of this.cache) if (v.vence <= agora) this.cache.delete(k);
      if (this.cache.size >= MAX_CACHE) this.cache.clear();
    }
    const valor = ler();
    this.cache.set(chave, { vence: agora + VALIDADE_PAINEL_MS, valor });
    valor.catch(() => {
      if (this.cache.get(chave)?.valor === valor) this.cache.delete(chave);
    });
    return valor;
  }
}
