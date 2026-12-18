import { BadRequestException, Injectable } from '@nestjs/common';
import {
  ComercialErpService,
  NegociacaoErp,
} from '../erp-gateway/comercial-erp.service';
import { LoadRecordsService } from '../erp-gateway/load-records.service';
import { negociacaoAutorizada } from './grupo-autorizacao';

/** Negociação vigente do ERP (TipoNegociacao), com grupo, desconto e teto padrão. */
export type NegociacaoAtiva = NegociacaoErp;

@Injectable()
export class NegotiationService {
  constructor(
    private readonly erp: ComercialErpService,
    private readonly lr: LoadRecordsService,
  ) {}

  /**
   * Negociações ativas do ERP (TipoNegociacao, versão vigente). Com `codparc`,
   * só as que o grupo de autorização do parceiro permite, como o ERP confere
   * ao gravar o pedido.
   *
   * `codvend` fica na assinatura pelo contrato da rota, mas não ordena mais:
   * a contagem das mais usadas pelo vendedor varria a TGFCAB e, pela API
   * Gateway, leva de 12 s a 24 s (ou estoura a memória do ERP) na fila única
   * do loadRecords. `do_vendedor` vem sempre false.
   *
   * `pix` vem sempre false: o Pix pelo ERP (regra 209 da Social) não existe
   * na API Gateway; o Pix é pelo Mercado Pago.
   */
  async list(_codvend?: number, codparc?: number) {
    const [ativas, grupo] = await Promise.all([
      this.erp.negociacoesVigentes(),
      codparc ? this.grupoDoParceiro(codparc) : Promise.resolve(undefined),
    ]);
    return ativas
      .filter((n) => !/bom\s*dia/i.test(n.descricao))
      .filter((n) => grupo === undefined || negociacaoAutorizada(grupo, n.grupoautor))
      .map((n) => formatar(n));
  }

  /** Negociações ativas indexadas por `CODTIPVENDA` (mesma fonte do `GET /negotiations`). */
  async findAtivasPorCodigo(): Promise<Map<number, NegociacaoAtiva>> {
    const ativas = await this.erp.negociacoesVigentes();
    return new Map(ativas.map((n) => [n.codtipvenda, n]));
  }

  /** GRUPOAUTOR do parceiro (TGFPAR, aba Crédito); null quando vazio. */
  async grupoDoParceiro(codparc: number): Promise<string | null> {
    const l = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: 'CODPARC,GRUPOAUTOR',
      expressao: 'this.CODPARC = ?',
      parametros: [{ valor: codparc, tipo: 'I' }],
      ordem: 'this.CODPARC',
    });
    return l?.GRUPOAUTOR?.trim() ? l.GRUPOAUTOR : null;
  }

  /**
   * 400 se a negociação ativa tem grupo de autorização que o parceiro não
   * tem: o ERP recusaria o pedido (CORE_E01861). Negociação fora da lista
   * de ativas fica para o ERP decidir.
   */
  async exigirAutorizada(codparc: number, codtipvenda: number): Promise<void> {
    const ativas = await this.findAtivasPorCodigo();
    const n = ativas.get(codtipvenda);
    if (!n?.grupoautor) return;
    const grupo = await this.grupoDoParceiro(codparc);
    if (!negociacaoAutorizada(grupo, n.grupoautor)) {
      throw new BadRequestException(
        `Negociação ${codtipvenda} não autorizada para este cliente (grupo de autorização).`,
      );
    }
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
     * Desconto por item até onde o B2B aceita: o "% Desconto máximo"
     * (DESCMAX) da negociação; sem ele, a taxa da negociação no ERP.
     */
    desconto_maximo: Math.round((n.descmax ?? taxa) * 100) / 100,
    /** Teto do total do pedido: "Valor máximo p/ venda" (VENDAMAX) da negociação. */
    valor_maximo: n.vendamax,
  };
}
