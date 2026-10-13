import { Injectable } from '@nestjs/common';
import { SankhyaRepository } from '../sankhya/sankhya.repository';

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
    const [doVendedor, ativas, pix] = await Promise.all([
      codvend ? this.repo.findNegociacoes(codvend, 20) : Promise.resolve([]),
      this.repo.findNegociacoesAtivas(),
      this.repo.findNegociacoesPix(),
    ]);

    const ehPix = new Set(pix);
    // As de "Bom dia" não são oferecidas no pedido, nem no site nem no app.
    const ativasPorCodigo = new Map(
      ativas
        .filter((n) => !/bom\s*dia/i.test(n.descricao ?? ''))
        .map((n) => [Number(n.codtipvenda), n.descricao?.trim() ?? '']),
    );

    const saida: {
      codtipvenda: number;
      descricao: string;
      do_vendedor: boolean;
      pix: boolean;
    }[] = [];

    // Mais usada pelo vendedor só entra se ainda estiver ativa no ERP.
    for (const n of doVendedor) {
      const codigo = Number(n.codtipvenda);
      if (!ativasPorCodigo.has(codigo)) continue;
      saida.push({
        codtipvenda: codigo,
        descricao: ativasPorCodigo.get(codigo)!,
        do_vendedor: true,
        pix: ehPix.has(codigo),
      });
      ativasPorCodigo.delete(codigo);
    }

    for (const [codigo, descricao] of ativasPorCodigo) {
      saida.push({
        codtipvenda: codigo,
        descricao,
        do_vendedor: false,
        pix: ehPix.has(codigo),
      });
    }

    return saida;
  }
}
