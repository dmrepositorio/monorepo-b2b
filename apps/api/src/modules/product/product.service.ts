import { Injectable, NotFoundException } from '@nestjs/common';
import {
  EstoqueLocal,
  ProdutoBusca,
  ProdutoDetalhe,
  SankhyaRepository,
} from '../sankhya/sankhya.repository';

/**
 * Consulta de produto e estoque — a aba de estoque do app.
 *
 * O preço sai do `SNK_PRECO(CODTAB, CODPROD)`, a function do próprio Sankhya.
 * Medido contra pedidos reais: bate na quarta casa (produto 142469 -> 126,507;
 * 142471 -> 107,2274, iguais ao que o ERP cobrou). Por isso não recalculamos
 * preço por fora — a tentativa anterior, deduzindo a tabela vigente por
 * TGFEXC/TGFTAB, errava (dava 130,4196 no primeiro caso).
 *
 * O contrato aqui é bem menor que o da API antiga de propósito: imagens,
 * part number, aplicações, categoria, promoção e garantia vinham de views
 * `vw_js_app_*` e da tabela `AD_APPPRODUTODETALHE`, que são da JS Peças e
 * **não existem** na base da Social (verificado em ALL_OBJECTS).
 */
@Injectable()
export class ProductService {
  constructor(private readonly repo: SankhyaRepository) {}

  /**
   * Sem `termo` devolve a vitrine inteira, paginada — é o que alimenta a
   * rolagem infinita do grid. `proximo` é o cursor da página seguinte; nulo
   * significa que acabou.
   */
  async search(params: {
    termo?: string;
    codemp: number;
    codparc?: number;
    depoisDe?: number;
    limit?: number;
  }) {
    const codtab = await this.repo.findCodtabDoCliente(params.codparc);
    const limit = params.limit ?? 40;

    const produtos = await this.repo.searchProdutos({
      termo: params.termo,
      codemp: params.codemp,
      codtab,
      depoisDe: params.depoisDe,
      limit,
    });

    return {
      codtab,
      // Página cheia significa que provavelmente há mais. Página curta é o
      // fim — evita uma chamada extra só para descobrir que acabou.
      proximo:
        produtos.length === limit
          ? Number(produtos[produtos.length - 1].codprod)
          : null,
      produtos: produtos.map((p) => this.format(p)),
    };
  }

  async findOne(params: {
    codprod: number;
    codemp: number;
    codparc?: number;
  }) {
    const codtab = await this.repo.findCodtabDoCliente(params.codparc);

    const produto = await this.repo.findProdutoDetalhe(
      params.codprod,
      params.codemp,
      codtab,
    );

    if (!produto) throw new NotFoundException('Produto não encontrado');

    const locais = await this.repo.findEstoquePorLocal(params.codprod);

    return {
      ...this.format(produto),
      codtab,
      complemento: produto.compldesc?.trim() || null,
      ncm: produto.ncm?.trim() || null,
      caracteristicas: produto.caracteristicas?.trim() || null,
      grupo: produto.codgrupoprod
        ? {
            codigo: Number(produto.codgrupoprod),
            descricao: produto.descrgrupoprod?.trim() ?? null,
          }
        : null,
      estoque_por_local: locais.map((l) => this.formatLocal(l)),
    };
  }

  private format(p: ProdutoBusca | ProdutoDetalhe) {
    const agrupamento = Number(p.agrupmin ?? 1);

    return {
      codprod: Number(p.codprod),
      descrprod: p.descrprod?.trim() ?? null,
      referencia: p.referencia?.trim() || null,
      marca: p.marca?.trim() || null,
      unidade: p.codvol?.trim() || null,
      disponivel: Number(p.disponivel ?? 0),
      // Sem preço de tabela o ERP recusaria o item; devolver 0 faria a tela
      // mostrar "R$ 0,00" como se fosse de graça.
      preco: Number(p.preco ?? 0) || null,
      /**
       * Quantidade mínima e o salto entre quantidades. O ERP recusa o pedido
       * inteiro com "deve ser negociado em múltiplos de X" — a tela precisa
       * travar o campo antes, senão o vendedor só descobre dias depois, na
       * sincronização, longe do cliente.
       */
      agrupamento_minimo:
        p.impoe_agrup === 'S' && agrupamento > 1 ? agrupamento : null,
    };
  }

  private formatLocal(l: EstoqueLocal) {
    return {
      codemp: Number(l.codemp ?? 0),
      empresa: l.nomeempresa?.trim() ?? null,
      codlocal: Number(l.codlocal ?? 0),
      local: l.descrlocal?.trim() ?? null,
      estoque: Number(l.estoque ?? 0),
      reservado: Number(l.reservado ?? 0),
      disponivel: Number(l.disponivel ?? 0),
      // Informativo. Em homologação todas as linhas têm a mesma data (marca da
      // cópia da base), então não serve para decidir sincronismo.
      atualizado_em: l.dh_alteracao ?? null,
    };
  }
}
