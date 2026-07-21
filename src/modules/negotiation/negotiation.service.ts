import { Injectable } from '@nestjs/common';
import { SankhyaRepository } from '../sankhya/sankhya.repository';

@Injectable()
export class NegotiationService {
  constructor(private readonly repo: SankhyaRepository) {}

  /**
   * As do vendedor primeiro, completando com as mais usadas da empresa.
   *
   * Só o histórico do vendedor não serve: quem vende pouco (ou entrou agora)
   * ficaria com uma ou nenhuma opção e não conseguiria fechar pedido. Só o
   * geral também não: perde a forma de pagamento que ele usa todo dia.
   */
  async list(codvend?: number, limit = 20) {
    const doVendedor = codvend
      ? await this.repo.findNegociacoes(codvend, limit)
      : [];

    const gerais = await this.repo.findNegociacoes(null, limit);

    const vistos = new Set<number>();
    const saida: {
      codtipvenda: number;
      descricao: string;
      do_vendedor: boolean;
    }[] = [];

    for (const { lista, doVend } of [
      { lista: doVendedor, doVend: true },
      { lista: gerais, doVend: false },
    ]) {
      for (const n of lista) {
        const codigo = Number(n.codtipvenda);
        if (vistos.has(codigo) || saida.length >= limit) continue;

        vistos.add(codigo);
        saida.push({
          codtipvenda: codigo,
          descricao: n.descricao?.trim() ?? '',
          do_vendedor: doVend,
        });
      }
    }

    return saida;
  }
}
