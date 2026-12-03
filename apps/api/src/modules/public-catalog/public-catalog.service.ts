import { Injectable } from '@nestjs/common';
import { ProductService } from '../product/product.service';

type UnidadeSemSaldo<U> = Omit<U, 'disponivel' | 'estoque' | 'reservado'>;
type ProdutoSemSaldo<T> = Omit<
  T,
  'disponivel' | 'estoque' | 'reservado' | 'estoque_por_local' | 'unidades'
> &
  (T extends { unidades: Array<infer U> }
    ? { unidades: UnidadeSemSaldo<U>[] }
    : T extends { unidades?: Array<infer U> }
      ? { unidades?: UnidadeSemSaldo<U>[] }
      : object);

/**
 * Catálogo aberto — o que o visitante vê antes de entrar (sem preço e sem saldo).
 *
 * Preço e saldo de estoque só existem para usuário autenticado. Aqui isso é
 * garantido em dois pontos, de propósito:
 *
 *   1. a consulta nem chama o `SNK_PRECO` (`semPreco`), porque com CODTAB 0 ele
 *      devolveria o preço base — que é justamente o que não pode vazar;
 *   2. `preco`, `preco_original`, `codtab` e os campos de saldo (`disponivel`,
 *      `unidades[].disponivel`, `estoque_por_local`) são **removidos** do objeto,
 *      em vez de irem nulos ou zerados, para não existir o campo no JSON nem no
 *      HTML renderizado no servidor (e zero leria como "sem estoque").
 *
 * Busca por placa também fica de fora: ela custa por consulta e é benefício de
 * cliente, não isca de vitrine.
 */
@Injectable()
export class PublicCatalogService {
  /** Filial padrão usada na consulta interna quando o visitante não informa uma. */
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

    return {
      ...resto,
      produtos: produtos.map((p) => this.semSaldo(this.semPreco(p))),
    };
  }

  async findOne(params: { codprod: number; codemp?: number }) {
    const { codtab: _codtab, ...produto } = await this.productService.findOne({
      codprod: params.codprod,
      codemp: params.codemp ?? this.codempPadrao,
      semPreco: true,
    });

    return this.semSaldo(this.semPreco(produto));
  }

  async findSimilares(params: { codprod: number; codemp?: number }) {
    const data = await this.productService.findSimilares({
      codprod: params.codprod,
      codemp: params.codemp ?? this.codempPadrao,
      semPreco: true,
    });
    return {
      produtos: data.produtos.map((p) => this.semSaldo(this.semPreco(p))),
    };
  }

  /** Tira o campo em vez de zerá-lo: nulo ainda seria um preço no contrato. */
  private semPreco<
    T extends { preco?: number | null; preco_original?: number | null },
  >(produto: T) {
    const { preco: _preco, preco_original: _original, ...resto } = produto;
    return resto;
  }

  /**
   * Tira os campos de saldo em vez de zerá-los: zero leria como "sem estoque"
   * no contrato público.
   */
  private semSaldo<
    U extends {
      disponivel?: number | null;
      estoque?: number | null;
      reservado?: number | null;
    },
    T extends {
      disponivel?: number | null;
      estoque?: number | null;
      reservado?: number | null;
      estoque_por_local?: unknown;
      unidades?: U[];
    },
  >(produto: T): ProdutoSemSaldo<T> {
    const {
      disponivel: _disponivel,
      estoque: _estoque,
      reservado: _reservado,
      estoque_por_local: _locais,
      unidades,
      ...resto
    } = produto;

    if (!Array.isArray(unidades)) {
      return resto as ProdutoSemSaldo<T>;
    }

    return {
      ...resto,
      unidades: unidades.map(
        ({
          disponivel: _uDisponivel,
          estoque: _uEstoque,
          reservado: _uReservado,
          ...unidade
        }) => unidade,
      ),
    } as ProdutoSemSaldo<T>;
  }
}
