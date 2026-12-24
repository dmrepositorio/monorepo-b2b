import { BadRequestException, Injectable } from '@nestjs/common';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { CheckinStore } from '../checkin/checkin.store';
import { PrismaService } from '../../prisma/prisma.service';
import { MetasErpService, type QuemGrava } from './metas-erp.service';
import {
  PainelErpService,
  PeriodoMes,
  diasUteisRestantes,
  formatarMes,
  hojeBrasilia,
  limitesMes,
  somarDias,
} from './painel-erp.service';

/** Linha da meta: meta e movimento do ERP. */
export type MetaVendedor = {
  datamov: string | null;
  meta_mes: number | null;
  venda_mes: number | null;
  pedidos_faturar: number | null;
  devolucao_mes: number | null;
  /// "Donos MC" da Social (FC_ACUM_VLREXCLIQ_SOCIAL2): sem equivalente no ERP padrão.
  excedente_mes: number | null;
  meta_dia: number | null;
  venda_dia: number | null;
  dias_restantes: number | null;
  dt_atualizacao: string | null;
  pedidos_hoje: number | null;
  pedidos_hoje_valor: number | null;
  pedidos_mes: number | null;
  pedidos_mes_valor: number | null;
};

export type DashboardPendencia = {
  title: string;
  subtitle: string;
  codparc?: number;
  visit_id?: number;
};

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checkins: CheckinStore,
    private readonly clientesErp: ClientesErpService,
    private readonly erp: PainelErpService,
    private readonly metas: MetasErpService,
  ) {}

  /** Painel da empresa (B2B): o que ela comprou e o que está em aberto. */
  async resumoEmpresa(codparc: number) {
    const resumo = await this.erp.resumoCliente(codparc, hojeBrasilia());

    return {
      comprado_mes: round(resumo.comprado_mes),
      pedidos_mes: resumo.pedidos_mes,
      pedidos_abertos: resumo.pedidos_abertos,
      valor_aberto: round(resumo.valor_aberto),
      limite_credito: round(resumo.limite_credito),
      tem_limite: resumo.limite_credito > 0,
      ultima_compra: resumo.ultima_compra,
      ultimos_pedidos: resumo.ultimos.map((p) => ({
        nunota: p.nunota,
        dtneg: p.dtneg,
        valor: p.vlrnota,
        status: p.statusnota,
      })),
    };
  }

  /**
   * Meta (do Sankhya) e realizado (notas do ERP) do mês. Sem
   * `periodo`, o mês corrente ao vivo; com ele, o mês fechado.
   */
  async metaDoMes(codvend: number, periodo?: PeriodoMes) {
    const hoje = hojeBrasilia();
    const p = periodo ?? mesAtualBrasilia();
    const [meta, mov] = await Promise.all([
      this.erp.metaVendedor(codvend, p),
      this.erp.movimentoVendedor(codvend, p, periodo ? undefined : hoje),
    ]);
    const metaMes = meta ?? 0;
    const diasRestantes = periodo ? 0 : diasUteisRestantes(hoje);
    const { lido_em, ...valores } = mov;
    const linha: MetaVendedor = {
      ...valores,
      meta_mes: metaMes,
      excedente_mes: null,
      dias_restantes: diasRestantes,
      meta_dia:
        !periodo && diasRestantes > 0
          ? Math.max(metaMes - mov.venda_mes, 0) / diasRestantes
          : 0,
      datamov: periodo ? somarDias(limitesMes(p).proximo, -1) : hoje,
      dt_atualizacao: agoraBrasilia(new Date(lido_em)),
    };

    if (periodo && this.semDadosNoMes(linha)) {
      return { tem_meta: false, meta_mes: null, realizado_mes: null };
    }

    return this.format(linha);
  }

  /** Metas de um mês (`AAAA-MM`) de todos os vendedores, lidas do Sankhya. */
  async metasDoMes(mes: unknown) {
    const metas = await this.erp.metasDoMes(periodoDe(mes));
    return metas.map((x) => ({ codvend: x.codvend, mes, valor: x.valor, editavel: x.editavel }));
  }

  /** Cria, altera ou tira (zero) a meta do vendedor no mês, no Sankhya. */
  async gravarMeta(
    codvend: number,
    mes: unknown,
    p: { valor: number; anterior: number },
    quem: QuemGrava,
  ) {
    try {
      const m = await this.metas.gravar(codvend, periodoDe(mes), p, quem);
      return { ...m, mes };
    } finally {
      this.erp.esquecerMetas();
    }
  }

  /**
   * Home e relatório do vendedor: meta, visitas e pendências reais.
   *
   * Sem `mes` (ou quando `mes` é o mês corrente), devolve os números ao vivo
   * exatamente como hoje. Quando `mes` aponta para um dos 11 meses anteriores,
   * filtra meta e visitas exclusivamente para aquele mês fechado.
   */
  async resumoVendedor(codvend: number, mes?: unknown, opcoes: { semMeta?: boolean } = {}) {
    const periodo = this.resolverPeriodo(mes);
    // Sem o recurso de metas, nem consulta a TGFMET: a home segue sem a meta.
    const meta = (p?: PeriodoMes) =>
      opcoes.semMeta
        ? Promise.resolve({ tem_meta: false, meta_mes: null, realizado_mes: null })
        : this.metaDoMes(codvend, p);

    if (periodo) {
      const [metaMes, visitasAgendadas] = await Promise.all([
        meta(periodo),
        this.contarVisitasNoMes(codvend, periodo),
      ]);

      return {
        visitas_agendadas: visitasAgendadas,
        meta: metaMes,
        checkups_pendentes: [] as DashboardPendencia[],
        followups_pendentes: [] as DashboardPendencia[],
      };
    }

    const [metaMes, visitasAgendadas, checkups, followups] = await Promise.all([
      meta(),
      this.contarVisitas(codvend),
      this.checkupsPendentes(codvend),
      this.followupsPendentes(codvend),
    ]);

    return {
      visitas_agendadas: visitasAgendadas,
      meta: metaMes,
      checkups_pendentes: checkups,
      followups_pendentes: followups,
    };
  }

  /**
   * Valida `mes=AAAA-MM` (opcional) dentro da janela de 12 meses (corrente +
   * 11 anteriores, no fuso de Brasília). Retorna `undefined` quando o parâmetro
   * não foi enviado ou corresponde ao mês corrente.
   */
  private resolverPeriodo(mes?: unknown): PeriodoMes | undefined {
    if (mes === undefined) return undefined;

    if (typeof mes !== 'string' || !MES_REGEX.test(mes)) {
      throw new BadRequestException(
        'Parâmetro mes inválido. Use o formato AAAA-MM (ex.: 2026-11).',
      );
    }

    const [anoStr, mesStr] = mes.split('-');
    const pedido: PeriodoMes = { ano: Number(anoStr), mes: Number(mesStr) };
    const atual = mesAtualBrasilia();
    const diff = serialMes(atual) - serialMes(pedido);

    if (diff < 0 || diff > MESES_ANTERIORES_MAX) {
      const minimo = formatarMes(subtrairMeses(atual, MESES_ANTERIORES_MAX));
      const maximo = formatarMes(atual);
      throw new BadRequestException(
        `Mês fora do intervalo permitido. Informe um mês entre ${minimo} e ${maximo} (últimos 12 meses).`,
      );
    }

    return diff === 0 ? undefined : pedido;
  }

  private semDadosNoMes(linha: MetaVendedor): boolean {
    return (
      Number(linha.meta_mes ?? 0) <= 0 &&
      Number(linha.venda_mes ?? 0) === 0 &&
      Number(linha.pedidos_faturar ?? 0) === 0 &&
      Number(linha.devolucao_mes ?? 0) === 0 &&
      Number(linha.excedente_mes ?? 0) === 0 &&
      Number(linha.pedidos_mes ?? 0) === 0 &&
      Number(linha.pedidos_mes_valor ?? 0) === 0
    );
  }

  private async contarVisitas(codvend: number) {
    return this.prisma.visits.count({
      where: {
        seller_code: codvend,
        status: 'scheduled',
        scheduled_at: { gte: new Date() },
      },
    });
  }

  private async contarVisitasNoMes(codvend: number, periodo: PeriodoMes) {
    const { inicio, fimExclusivo } = intervaloMesBrasilia(periodo);
    return this.prisma.visits.count({
      where: {
        seller_code: codvend,
        status: { in: ['scheduled', 'done'] },
        scheduled_at: { gte: inicio, lt: fimExclusivo },
      },
    });
  }

  /**
   * Clientes da carteira sem check-in há mais de 30 dias (ou nunca), os mais
   * esquecidos primeiro. A carteira vem do ERP; os check-ins, do B2B.
   */
  private async checkupsPendentes(codvend: number): Promise<DashboardPendencia[]> {
    const [carteira, ultimos] = await this.carteira(codvend);

    return carteira
      .map((c) => {
        const ultimo = ultimos.get(Number(c.codparc)) ?? null;
        return { c, ultimo, dias: this.diasDesde(ultimo) };
      })
      .filter((x) => x.dias === null || x.dias > DIAS_SEM_CHECKIN)
      .sort(
        (a, b) =>
          (a.ultimo?.getTime() ?? -Infinity) - (b.ultimo?.getTime() ?? -Infinity) ||
          Number(a.c.codparc) - Number(b.c.codparc),
      )
      .slice(0, LIMITE_CHECKUPS)
      .map(({ c, ultimo, dias }) => ({
        codparc: Number(c.codparc),
        title: (c.nomeparc ?? `Cliente #${c.codparc}`).trim(),
        subtitle: this.rotuloCheckin(ultimo, dias),
      }));
  }

  /**
   * A carteira pela API Gateway, 50 por leitura. Os nunca visitados vêm
   * primeiro e na ordem do código, que é a ordem da leitura: com
   * LIMITE_CHECKUPS deles em mãos, o resto da carteira não muda a lista.
   */
  private async carteira(codvend: number) {
    const ultimos = await this.checkins.ultimoPorCliente(codvend);
    const carteira: { codparc: number; nomeparc: string | null }[] = [];
    let nuncaVisitados = 0;
    for await (const pagina of this.clientesErp.carteiraAtiva(codvend)) {
      carteira.push(...pagina);
      nuncaVisitados += pagina.filter((c) => !ultimos.has(c.codparc)).length;
      if (nuncaVisitados >= LIMITE_CHECKUPS) break;
    }
    return [carteira, ultimos] as const;
  }

  private async followupsPendentes(codvend: number): Promise<DashboardPendencia[]> {
    const visitas = await this.prisma.visits.findMany({
      where: { seller_code: codvend, status: 'scheduled' },
      orderBy: { scheduled_at: 'asc' },
      take: 10,
    });

    return visitas.map((v) => ({
      visit_id: Number(v.id),
      title: v.customer_name,
      subtitle: this.rotuloVisita(v.scheduled_at),
    }));
  }

  private rotuloCheckin(ultimo: Date | null, dias: number | null) {
    if (!ultimo) return 'Sem check-in registrado';
    if (dias === null || dias <= 0) return 'Check-in recente';
    if (dias === 1) return 'Última visita há 1 dia';
    return `Última visita há ${dias} dias`;
  }

  /**
   * A visita é gravada em UTC e o servidor roda em UTC: sem fuso explícito,
   * a das 17h aparecia como 20h e o "hoje" virava às 21h de Brasília.
   */
  private rotuloVisita(quando: Date) {
    const dia = (d: Date) => Date.parse(d.toLocaleDateString('sv-SE', { timeZone: FUSO }));
    const diff = Math.round((dia(quando) - dia(new Date())) / 86_400_000);
    const hora = quando.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: FUSO,
    });

    if (diff < 0) {
      const atraso = Math.abs(diff);
      if (atraso === 1) return `Atrasada · ontem às ${hora}`;
      return `Atrasada · há ${atraso} dias`;
    }
    if (diff === 0) return `Hoje · ${hora}`;
    if (diff === 1) return `Amanhã · ${hora}`;
    return `${quando.toLocaleDateString('pt-BR', { timeZone: FUSO })} · ${hora}`;
  }

  private inicioDoDia(data: Date) {
    return new Date(data.getFullYear(), data.getMonth(), data.getDate());
  }

  private diasDesde(data: Date | null) {
    if (!data) return null;
    const hoje = this.inicioDoDia(new Date());
    const dia = this.inicioDoDia(data);
    return Math.floor((hoje.getTime() - dia.getTime()) / 86_400_000);
  }

  private format(linha: MetaVendedor) {
    const meta = Number(linha.meta_mes ?? 0);

    const realizado =
      Number(linha.venda_mes ?? 0) +
      Number(linha.pedidos_faturar ?? 0) -
      Number(linha.devolucao_mes ?? 0);

    return {
      tem_meta: meta > 0,
      meta_mes: meta,
      realizado_mes: round(realizado),
      percentual: meta > 0 ? round((realizado / meta) * 100) : null,
      falta: meta > 0 ? round(Math.max(meta - realizado, 0)) : null,
      meta_dia: round(Number(linha.meta_dia ?? 0)),
      venda_dia: round(Number(linha.venda_dia ?? 0)),
      dias_restantes: Number(linha.dias_restantes ?? 0),
      venda_mes: round(Number(linha.venda_mes ?? 0)),
      pedidos_faturar: round(Number(linha.pedidos_faturar ?? 0)),
      devolucao_mes: round(Number(linha.devolucao_mes ?? 0)),
      excedente_mes: linha.excedente_mes === null ? null : round(Number(linha.excedente_mes)),
      datamov: linha.datamov,
      atualizado_em: linha.dt_atualizacao,
      pedidos_hoje: Number(linha.pedidos_hoje ?? 0),
      pedidos_hoje_valor: round(Number(linha.pedidos_hoje_valor ?? 0)),
      pedidos_mes: Number(linha.pedidos_mes ?? 0),
      pedidos_mes_valor: round(Number(linha.pedidos_mes_valor ?? 0)),
    };
  }
}

/** Fuso da Social: as visitas são marcadas no horário de Brasília. */
const FUSO = 'America/Sao_Paulo';

/** Cliente sem check-in há mais que isso entra em "Checkups pendentes". */
const DIAS_SEM_CHECKIN = 30;
const LIMITE_CHECKUPS = 10;
const MES_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Janela permitida: mês corrente + 11 anteriores = 12 meses. */
const MESES_ANTERIORES_MAX = 11;

function serialMes(p: PeriodoMes): number {
  return p.ano * 12 + (p.mes - 1);
}

function mesAtualBrasilia(agora = new Date()): PeriodoMes {
  const [anoStr, mesStr] = agora
    .toLocaleDateString('sv-SE', { timeZone: FUSO })
    .split('-');
  return { ano: Number(anoStr), mes: Number(mesStr) };
}

function subtrairMeses(p: PeriodoMes, quantidade: number): PeriodoMes {
  const serial = serialMes(p) - quantidade;
  return { ano: Math.floor(serial / 12), mes: (serial % 12) + 1 };
}

/** Agora no fuso de Brasília, AAAA-MM-DDTHH:MM:SS (como o ERP devolvia). */
function agoraBrasilia(agora = new Date()): string {
  return agora.toLocaleString('sv-SE', { timeZone: FUSO }).replace(' ', 'T');
}

function intervaloMesBrasilia(p: PeriodoMes): { inicio: Date; fimExclusivo: Date } {
  const proximo = subtrairMeses(p, -1);
  return {
    inicio: new Date(`${formatarMes(p)}-01T00:00:00-03:00`),
    fimExclusivo: new Date(`${formatarMes(proximo)}-01T00:00:00-03:00`),
  };
}

function round(valor: number) {
  return Math.round(valor * 100) / 100;
}

function periodoDe(mes: unknown): PeriodoMes {
  if (typeof mes !== 'string' || !MES_REGEX.test(mes)) {
    throw new BadRequestException('Mês inválido. Use o formato AAAA-MM (ex.: 2026-11).');
  }
  const [ano, m] = mes.split('-').map(Number);
  return { ano, mes: m };
}
