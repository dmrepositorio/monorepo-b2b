import { Injectable } from '@nestjs/common';
import { ProductService } from '../product/product.service';

/**
 * Catálogo aberto — o que o visitante vê antes de entrar.
 *
 * Preço só existe para empresa logada. Aqui isso é garantido em dois pontos,
 * de propósito:
 *
 *   1. a consulta nem chama o `SNK_PRECO` (`semPreco`), porque com CODTAB 0 ele
 *      devolveria o preço base — que é justamente o que não pode vazar;
 *   2. `preco` e `codtab` são **removidos** do objeto, em vez de irem nulos,
 *      para não existir o campo no JSON nem no HTML renderizado no servidor.
 *
 * Busca por placa também fica de fora: ela custa por consulta e é benefício de
 * cliente, não isca de vitrine.
 */
@Injectable()
export class PublicCatalogService {
  /** Filial usada só para calcular disponibilidade de quem não escolheu uma. */
  private readonly codempPadrao: number;

  constructor(private readonly productService: ProductService) {
    this.codempPadrao = Number(process.env.EMPRESA_PADRAO_CODEMP ?? 1);
  }

  async search(params: {
    termo?: string;
    codemp?: number;
    codgrupoprod?: number;
    promocao?: boolean;
    depoisDe?: number;
    limit?: number;
  }) {
    const { codtab: _codtab, produtos, ...resto } = await this.productService.search({
      termo: params.termo,
      codemp: params.codemp ?? this.codempPadrao,
      codgrupoprod: params.codgrupoprod,
      promocao: params.promocao,
      depoisDe: params.depoisDe,
      limit: params.limit,
      semPreco: true,
    });

    return { ...resto, produtos: produtos.map((p) => this.semPreco(p)) };
  }

  async findOne(params: { codprod: number; codemp?: number }) {
    const { codtab: _codtab, ...produto } = await this.productService.findOne({
      codprod: params.codprod,
      codemp: params.codemp ?? this.codempPadrao,
      semPreco: true,
    });

    return this.semPreco(produto);
  }

  async findSimilares(params: { codprod: number; codemp?: number }) {
    const data = await this.productService.findSimilares({
      codprod: params.codprod,
      codemp: params.codemp ?? this.codempPadrao,
      semPreco: true,
    });
    return { produtos: data.produtos.map((p) => this.semPreco(p)) };
  }

  /** Tira o campo em vez de zerá-lo: nulo ainda seria um preço no contrato. */
  private semPreco<
    T extends { preco?: number | null; preco_original?: number | null },
  >(produto: T) {
    const { preco: _preco, preco_original: _original, ...resto } = produto;
    return resto;
  }
}
