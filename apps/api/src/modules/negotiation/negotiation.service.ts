import { Injectable } from '@nestjs/common';
import { NegociacaoRow, SankhyaRepository } from '../sankhya/sankhya.repository';

@Injectable()
export class NegotiationService {
  constructor(private readonly repo: SankhyaRepository) {}

  /**
   * Todas as negociações ativas do ERP, com as que o vendedor mais usa no topo.
   *
   * A lista inteira porque o cliente B2B escolhe a forma de pagamento como
   * escolheria no ERP — cortar nas mais usadas escondia, por exemplo, o Pix
   * recém-criado. As do vendedor continuam primeiro para não obrigar quem
   * usa sempre a mesma a procurar entre 500.
   *
   * `pix` diz ao front que o pedido precisa de cobrança Pix antes de
   * confirmar (regra 209 do ERP).
   */
  async list(codvend?: number) {
    const [doVendedor, ativas, pix, tolerancia] = await Promise.all([
      codvend ? this.repo.findNegociacoes(codvend, 20) : Promise.resolve([]),
      this.repo.findNegociacoesAtivas(),
      this.repo.findNegociacoesPix(),
      this.repo.findToleranciaDesconto(),
    ]);

    const ehPix = new Set(pix);
    // As de "Bom dia" não são oferecidas no pedido, nem no site nem no app.
    const ativasPorCodigo = new Map(
      ativas
        .filter((n) => !/bom\s*dia/i.test(n.descricao ?? ''))
        .map((n) => [Number(n.codtipvenda), n]),
    );

    const saida: ReturnType<typeof formatar>[] = [];

    // Mais usada pelo vendedor só entra se ainda estiver ativa no ERP.
    for (const n of doVendedor) {
      const codigo = Number(n.codtipvenda);
      const ativa = ativasPorCodigo.get(codigo);
      if (!ativa) continue;
      saida.push(formatar(ativa, true, ehPix.has(codigo), tolerancia));
      ativasPorCodigo.delete(codigo);
    }

    for (const [codigo, ativa] of ativasPorCodigo) {
      saida.push(formatar(ativa, false, ehPix.has(codigo), tolerancia));
    }

    return saida;
  }

  /**
   * Negociações ativas no ERP indexadas por `CODTIPVENDA` (mesma fonte do
   * `GET /negotiations`: `TGFTPV.ATIVO = 'S'` na versão mais recente).
   */
  async findAtivasPorCodigo(): Promise<Map<number, NegociacaoRow>> {
    const ativas = await this.repo.findNegociacoesAtivas();
    return new Map(ativas.map((n) => [Number(n.codtipvenda), n]));
  }
}

function formatar(
  n: NegociacaoRow,
  doVendedor: boolean,
  pix: boolean,
  tolerancia: number,
) {
  const taxa = Number(n.taxajuro ?? 0);

  return {
    codtipvenda: Number(n.codtipvenda),
    descricao: n.descricao?.trim() ?? '',
    do_vendedor: doVendedor,
    pix,
    /**
     * Juro que o ERP soma ao preço de tabela do item nesta negociação (taxa
     * única incluída no preço — a 343 tem 3%). O preço do catálogo é o de
     * tabela; o pedido sai com ele × (1 + juro/100).
     */
    juro_no_preco: n.tiptaxa === 'U' && n.tipjuro === 'I' ? taxa : 0,
    /**
     * Desconto por item até onde o ERP aceita sem liberação: a taxa da
     * negociação mais a tolerância do evento 25. Acima disso o pedido sobe e
     * cai na liberação do ERP.
     */
    desconto_maximo: Math.round((taxa + tolerancia) * 100) / 100,
    /** Teto do total do pedido quando o vendedor aumenta preço (AD_VLRMAXVENDA). */
    valor_maximo: Number(n.vlrmaxvenda ?? 0) || null,
  };
}
