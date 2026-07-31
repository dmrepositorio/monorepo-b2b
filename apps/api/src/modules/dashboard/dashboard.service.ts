import { Injectable } from '@nestjs/common';
import { MetaVendedor, SankhyaRepository } from '../sankhya/sankhya.repository';

@Injectable()
export class DashboardService {
  constructor(private readonly repo: SankhyaRepository) {}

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
      // Zero aqui quase sempre é "não avaliado", não "sem crédito" — só 11%
      // dos cadastros novos têm limite. A tela precisa saber diferenciar.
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

    // Vendedor sem linha na carga (recém-criado, ou fora do escopo do job).
    // Devolver zeros mostraria "meta R$ 0,00 batida", que é pior que admitir
    // que não há meta.
    if (!linha) {
      return { tem_meta: false, meta_mes: null, realizado_mes: null };
    }

    return this.format(linha);
  }

  private format(linha: MetaVendedor) {
    const meta = Number(linha.meta_mes ?? 0);

    // Mesma conta do painel: o que já saiu, mais o que está pendente de
    // faturamento, menos o que voltou.
    const realizado =
      Number(linha.venda_mes ?? 0) +
      Number(linha.pedidos_faturar ?? 0) -
      Number(linha.devolucao_mes ?? 0);

    return {
      tem_meta: meta > 0,
      meta_mes: meta,
      realizado_mes: round(realizado),
      // Sem meta não há percentual: 0 dividiria por zero e viraria Infinity.
      percentual: meta > 0 ? round((realizado / meta) * 100) : null,
      falta: meta > 0 ? round(Math.max(meta - realizado, 0)) : null,
      meta_dia: Number(linha.meta_dia ?? 0),
      venda_dia: Number(linha.venda_dia ?? 0),
      dias_restantes: Number(linha.dias_restantes ?? 0),
      // Composição do realizado, para a tela poder detalhar.
      venda_mes: round(Number(linha.venda_mes ?? 0)),
      pedidos_faturar: round(Number(linha.pedidos_faturar ?? 0)),
      devolucao_mes: round(Number(linha.devolucao_mes ?? 0)),
      // A carga é diária: sem isso a tela não tem como saber que está velha.
      datamov: linha.datamov,
      atualizado_em: linha.dt_atualizacao,
    };
  }
}

function round(valor: number) {
  return Math.round(valor * 100) / 100;
}
