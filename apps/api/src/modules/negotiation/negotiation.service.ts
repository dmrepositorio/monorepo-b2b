import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ComercialErpService,
  NegociacaoErp,
} from '../erp-gateway/comercial-erp.service';

/** Negociação vigente do ERP com a condição de pagamento do B2B, se houver. */
export type NegociacaoAtiva = NegociacaoErp & {
  prazo: string | null;
  desconto_maximo: number | null;
  valor_maximo: number | null;
};

export type CondicaoPagamentoEntrada = {
  prazo?: string | null;
  desconto_maximo?: number | null;
  valor_maximo?: number | null;
};

const dec = (v: unknown): number | null => (v == null ? null : Number(v));

@Injectable()
export class NegotiationService {
  constructor(
    private readonly erp: ComercialErpService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Todas as negociações ativas do ERP (TipoNegociacao, versão vigente),
   * com prazo, desconto máximo e teto da condição de pagamento do B2B.
   *
   * `codvend` fica na assinatura pelo contrato da rota, mas não ordena mais:
   * a contagem das mais usadas pelo vendedor varria a TGFCAB e, pela API
   * Gateway, leva de 12 s a 24 s (ou estoura a memória do ERP) na fila única
   * do loadRecords. `do_vendedor` vem sempre false.
   *
   * `pix` vem sempre false: o Pix pelo ERP (regra 209 da Social) não existe
   * na API Gateway; o Pix é pelo Mercado Pago.
   */
  async list(_codvend?: number) {
    const ativas = await this.ativas();
    return ativas
      .filter((n) => !/bom\s*dia/i.test(n.descricao))
      .map((n) => formatar(n));
  }

  /** Negociações ativas indexadas por `CODTIPVENDA` (mesma fonte do `GET /negotiations`). */
  async findAtivasPorCodigo(): Promise<Map<number, NegociacaoAtiva>> {
    const ativas = await this.ativas();
    return new Map(ativas.map((n) => [n.codtipvenda, n]));
  }

  /** Cadastro de condições de pagamento, com a descrição vigente do ERP. */
  async listarCondicoes() {
    const [linhas, erp] = await Promise.all([
      this.prisma.condicoes_pagamento.findMany({ orderBy: { codtipvenda: 'asc' } }),
      this.erp.negociacoesVigentes(),
    ]);
    const porCodigo = new Map(erp.map((n) => [n.codtipvenda, n]));
    return linhas.map((c) => {
      const n = porCodigo.get(c.codtipvenda);
      return {
        codtipvenda: c.codtipvenda,
        descricao: n?.descricao ?? null,
        ativa_no_erp: !!n,
        taxa_erp: n?.taxajuro ?? null,
        prazo: c.prazo,
        desconto_maximo: dec(c.desconto_maximo),
        valor_maximo: dec(c.valor_maximo),
        updated_at: c.updated_at.toISOString(),
      };
    });
  }

  /** Grava (cria ou troca) a condição de uma negociação ativa no ERP. */
  async salvarCondicao(
    codtipvenda: number,
    e: CondicaoPagamentoEntrada,
    alteradoPor?: number | bigint | null,
  ) {
    const erp = await this.erp.negociacoesVigentes();
    if (!erp.some((n) => n.codtipvenda === codtipvenda)) {
      throw new NotFoundException(`Negociação ${codtipvenda} não está ativa no ERP.`);
    }
    const dados = {
      prazo: e.prazo?.trim() || null,
      desconto_maximo: e.desconto_maximo ?? null,
      valor_maximo: e.valor_maximo ?? null,
      alterado_por: alteradoPor != null ? BigInt(alteradoPor) : null,
      updated_at: new Date(),
    };
    await this.prisma.condicoes_pagamento.upsert({
      where: { codtipvenda },
      create: { codtipvenda, ...dados },
      update: dados,
    });
    return (await this.listarCondicoes()).find((c) => c.codtipvenda === codtipvenda)!;
  }

  async removerCondicao(codtipvenda: number) {
    const r = await this.prisma.condicoes_pagamento.deleteMany({ where: { codtipvenda } });
    if (!r.count) throw new NotFoundException('Condição de pagamento não encontrada.');
    return { removida: true, codtipvenda };
  }

  private async ativas(): Promise<NegociacaoAtiva[]> {
    const [erp, condicoes] = await Promise.all([
      this.erp.negociacoesVigentes(),
      this.prisma.condicoes_pagamento.findMany(),
    ]);
    const porCodigo = new Map(condicoes.map((c) => [c.codtipvenda, c]));
    return erp.map((n) => {
      const c = porCodigo.get(n.codtipvenda);
      return {
        ...n,
        prazo: c?.prazo ?? null,
        desconto_maximo: dec(c?.desconto_maximo),
        valor_maximo: dec(c?.valor_maximo),
      };
    });
  }
}

function formatar(n: NegociacaoAtiva) {
  const taxa = n.taxajuro;
  return {
    codtipvenda: n.codtipvenda,
    descricao: n.descricao,
    do_vendedor: false,
    pix: false,
    /**
     * Juro que o ERP soma ao preço de tabela do item nesta negociação (taxa
     * única incluída no preço). O preço do catálogo é o de tabela; o pedido
     * sai com ele × (1 + juro/100).
     */
    juro_no_preco: n.tiptaxa === 'U' && n.tipjuro === 'I' ? taxa : 0,
    /**
     * Desconto por item até onde o B2B aceita: o da condição de pagamento;
     * sem condição cadastrada, a taxa da negociação no ERP.
     */
    desconto_maximo: Math.round((n.desconto_maximo ?? taxa) * 100) / 100,
    /** Teto do total do pedido quando o vendedor aumenta preço (condição de pagamento). */
    valor_maximo: n.valor_maximo || null,
  };
}
