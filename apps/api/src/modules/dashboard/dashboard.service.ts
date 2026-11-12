import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { MetaVendedor, SankhyaRepository } from '../sankhya/sankhya.repository';

export type DashboardPendencia = {
  title: string;
  subtitle: string;
  codparc?: number;
  visit_id?: number;
};

@Injectable()
export class DashboardService {
  constructor(
    private readonly repo: SankhyaRepository,
    private readonly prisma: PrismaService,
  ) {}

  /** Painel da empresa (B2B): o que ela comprou e o que está em aberto. */
  async resumoEmpresa(codparc: number) {
    const [resumo, ultimos] = await Promise.all([
      this.repo.findResumoCliente(codparc),
      this.repo.findPedidosByCustomer(codparc, 5),
    ]);

    return {
      comprado_mes: round(Number(resumo?.comprado_mes ?? 0)),
      pedidos_mes: Number(resumo?.pedidos_mes ?? 0),
      pedidos_abertos: Number(resumo?.pedidos_abertos ?? 0),
      valor_aberto: round(Number(resumo?.valor_aberto ?? 0)),
      limite_credito: round(Number(resumo?.limite_credito ?? 0)),
      tem_limite: Number(resumo?.limite_credito ?? 0) > 0,
      ultima_compra: resumo?.ultima_compra ?? null,
      ultimos_pedidos: ultimos.map((p) => ({
        nunota: Number(p.nunota),
        dtneg: p.dtneg,
        valor: Number(p.vlrnota ?? 0),
        status: p.statusnota,
      })),
    };
  }

  async metaDoMes(codvend: number) {
    const linha = await this.repo.findMetaVendedor(codvend);

    if (!linha) {
      return { tem_meta: false, meta_mes: null, realizado_mes: null };
    }

    return this.format(linha);
  }

  /** Home do vendedor: meta, visitas e pendências reais. */
  async resumoVendedor(codvend: number) {
    const [meta, visitasAgendadas, checkups, followups] = await Promise.all([
      this.metaDoMes(codvend),
      this.contarVisitas(codvend),
      this.checkupsPendentes(codvend),
      this.followupsPendentes(codvend),
    ]);

    return {
      visitas_agendadas: visitasAgendadas,
      meta,
      checkups_pendentes: checkups,
      followups_pendentes: followups,
    };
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

  private async checkupsPendentes(codvend: number): Promise<DashboardPendencia[]> {
    const linhas = await this.repo.findCheckupsPendentes(codvend);

    return linhas.map((linha) => {
      const ultimo = this.parseDataErp(linha.ultimo_checkin);
      const dias = this.diasDesde(ultimo);

      return {
        codparc: Number(linha.codparc),
        title: (linha.nomeparc ?? `Cliente #${linha.codparc}`).trim(),
        subtitle: this.rotuloCheckin(ultimo, dias),
      };
    });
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

  private parseDataErp(bruto: string | null): Date | null {
    if (!bruto) return null;

    const m = /^(\d{2})(\d{2})(\d{4})[ T]?(\d{2}:\d{2}:\d{2})?/.exec(
      bruto.trim(),
    );

    if (!m) {
      const parsed = new Date(bruto);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }

    const [, dia, mes, ano, hora] = m;
    const parsed = new Date(`${ano}-${mes}-${dia}T${hora ?? '00:00:00'}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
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
      venda_dia: Number(linha.venda_dia ?? 0),
      dias_restantes: Number(linha.dias_restantes ?? 0),
      venda_mes: round(Number(linha.venda_mes ?? 0)),
      pedidos_faturar: round(Number(linha.pedidos_faturar ?? 0)),
      devolucao_mes: round(Number(linha.devolucao_mes ?? 0)),
      excedente_mes: round(Number(linha.excedente_mes ?? 0)),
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

function round(valor: number) {
  return Math.round(valor * 100) / 100;
}
