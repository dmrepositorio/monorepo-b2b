import { Injectable, NotFoundException } from '@nestjs/common';
import {
  EstoqueLocal,
  ProdutoBusca,
  ProdutoDetalhe,
  SankhyaRepository,
} from '../sankhya/sankhya.repository';
import { ProductImageService } from '../product-image/product-image.service';
import { naUnidade, unidadesPorProduto } from './unidades';

/**
 * Consulta de produto e estoque — a aba de estoque do app.
 *
 * O preço sai do `SNK_PRECO(CODTAB, CODPROD)`, a function do próprio Sankhya.
 * Medido contra pedidos reais: bate na quarta casa (produto 142469 -> 126,507;
 * 142471 -> 107,2274, iguais ao que o ERP cobrou). Por isso não recalculamos
 * preço por fora — a tentativa anterior, deduzindo a tabela vigente por
 * TGFEXC/TGFTAB, errava (dava 130,4196 no primeiro caso).
 *
 * O contrato aqui é bem menor que o da API antiga de propósito: part number,
 * aplicações, categoria, promoção e garantia vinham de views `vw_js_app_*` e
 * da tabela `AD_APPPRODUTODETALHE`, que são da JS Peças e **não existem** na
 * base da Social (verificado em ALL_OBJECTS).
 *
 * Imagem é a exceção: ela existe, mas fora do ERP. `AD_IMGPRODUTOS` é fila de
 * exportação e esvazia sozinha, então a foto vem do índice do bucket
 * (ProductImageService), não do Oracle.
 */
@Injectable()
export class ProductService {
  constructor(
    private readonly repo: SankhyaRepository,
    private readonly imagens: ProductImageService,
  ) {}

  /**
   * Sem `termo` devolve a vitrine inteira, paginada — é o que alimenta a
   * rolagem infinita do grid. `proximo` é o cursor da página seguinte; nulo
   * significa que acabou.
   */
  async search(params: {
    termo?: string;
    codemp: number;
    codparc?: number;
    codgrupoprod?: number;
    /** Só os produtos em promoção — a página de ofertas. */
    promocao?: boolean;
    depoisDe?: number;
    limit?: number;
    /** Catálogo público: não resolve tabela de preço nem chama o SNK_PRECO. */
    semPreco?: boolean;
    /** Catálogo público: não consulta saldo de estoque na TGFEST/TGFLOC. */
    semSaldo?: boolean;
    /** Conta de empresa: esconde os produtos de 1 centavo (ver centavo). */
    esconderCentavo?: boolean;
    /** PDV: só a peça do código, marca exata e sem similares. */
    estrito?: boolean;
  }) {
    const codtab = params.semPreco
      ? null
      : await this.repo.findCodtabDoCliente(params.codparc);
    const limit = params.limit ?? 40;

    const faixa = params.codgrupoprod
      ? await this.repo.faixaDoGrupo(params.codgrupoprod)
      : null;

    const produtos = await this.repo.searchProdutos({
      termo: params.termo,
      codemp: params.codemp,
      codtab,
      semSaldo: params.semSaldo,
      codparc: params.codparc,
      grupoDe: faixa?.de,
      grupoAte: faixa?.ate,
      promocao: params.promocao,
      depoisDe: params.depoisDe,
      limit,
      estrito: params.estrito,
    });

    // Com preço, quem decide é o preço: promoção do grupo de desconto que não
    // é o do cliente, ou que não ficou abaixo da tabela, sai. Sem preço
    // (público) não há como conferir, e valem as promoções para todos.
    const formatados = produtos
      .map((p) => this.format(p))
      .filter(
        (p) => !params.promocao || codtab === null || p.preco_original !== null,
      )
      .filter((p) => !params.esconderCentavo || !centavo(p.preco));

    // Uma consulta só para a página inteira, em vez de uma por produto.
    const [capas, comUnidades] = await Promise.all([
      this.imagens.capas(formatados.map((p) => p.codprod)),
      this.comUnidades(formatados),
    ]);

    return {
      codtab,
      // Página cheia significa que provavelmente há mais. Página curta é o
      // fim — evita uma chamada extra só para descobrir que acabou.
      proximo:
        produtos.length === limit
          ? Number(produtos[produtos.length - 1].codprod)
          : null,
      produtos: comUnidades.map((p) => ({
        ...p,
        // Só ~34% dos produtos têm foto. Nulo é o caso comum, não o erro — a
        // tela precisa ter placeholder de verdade.
        imagem: capas.get(p.codprod) ?? null,
      })),
    };
  }

  async findOne(params: {
    codprod: number;
    codemp: number;
    codparc?: number;
    /** Catálogo público: não resolve tabela de preço nem chama o SNK_PRECO. */
    semPreco?: boolean;
    /** Conta de empresa: esconde os produtos de 1 centavo (ver centavo). */
    esconderCentavo?: boolean;
  }) {
    const codtab = params.semPreco
      ? null
      : await this.repo.findCodtabDoCliente(params.codparc);

    const produto = await this.repo.findProdutoDetalhe(
      params.codprod,
      params.codemp,
      codtab,
      params.codparc,
    );

    if (!produto) throw new NotFoundException('Produto não encontrado');
    const base = this.format(produto);
    if (params.esconderCentavo && centavo(base.preco)) {
      throw new NotFoundException('Produto não encontrado');
    }

    const [locais, galeria, [formatado]] = await Promise.all([
      this.repo.findEstoquePorLocal(params.codprod, params.codemp),
      this.imagens.galeria(params.codprod),
      this.comUnidades([base]),
    ]);

    return {
      ...formatado,
      codtab,
      imagem: galeria[0] ?? null,
      imagens: galeria,
      complemento: produto.compldesc?.trim() || null,
      ncm: produto.ncm?.trim() || null,
      caracteristicas: produto.caracteristicas?.trim() || null,
      /**
       * Medidas e pesos do cadastro do ERP.
       *
       * As chaves vão sempre, mesmo vazias, porque a tela mostra os rótulos em
       * todo produto — o cliente precisa ver que o campo existe e está sem
       * preenchimento, não achar que a peça não tem peso.
       *
       * Cobertura medida sobre os 166.962 ativos de revenda: altura, largura e
       * espessura em 1,6%; peso bruto em 46%; peso líquido em 40%.
       */
      dimensoes: {
        altura_mm: medida(produto.altura),
        largura_mm: medida(produto.largura),
        espessura_mm: medida(produto.espessura),
        peso_bruto_kg: peso(produto.pesobruto),
        peso_liquido_kg: peso(produto.pesoliq),
      },
      grupo: produto.codgrupoprod
        ? {
            codigo: Number(produto.codgrupoprod),
            descricao: produto.descrgrupoprod?.trim() ?? null,
          }
        : null,
      estoque_por_local: locais.map((l) => this.formatLocal(l)),
    };
  }

  /**
   * Similares do produto (TGFPAL) — a mesma lista do painel "Produtos
   * alternativos" do ERP. Só os ativos de revenda: os inativos aparecem no
   * ERP, mas não dá para vender.
   */
  async findSimilares(params: {
    codprod: number;
    codemp: number;
    codparc?: number;
    semPreco?: boolean;
    /** Conta de empresa: esconde os produtos de 1 centavo (ver centavo). */
    esconderCentavo?: boolean;
  }) {
    const codtab = params.semPreco
      ? null
      : await this.repo.findCodtabDoCliente(params.codparc);

    const itens = await this.repo.findSimilares({
      codprod: params.codprod,
      codemp: params.codemp,
      codtab,
      codparc: params.codparc,
    });

    const formatados = itens
      .map((p) => this.format(p))
      .filter((p) => !params.esconderCentavo || !centavo(p.preco));
    const [capas, comUnidades] = await Promise.all([
      this.imagens.capas(formatados.map((p) => p.codprod)),
      this.comUnidades(formatados),
    ]);

    return {
      produtos: comUnidades.map((p) => ({
        ...p,
        imagem: capas.get(p.codprod) ?? null,
      })),
    };
  }

  /** Só os códigos dos similares (TGFPAL), para conferência de item duplicado/semelhante no carrinho. */
  async findCodigosSimilares(codprod: number) {
    const codigos = await this.repo.findCodigosSimilares(codprod);
    return { codigos };
  }

  /**
   * Só o preço, para quem já tem a lista de outro lugar: o app monta o pedido
   * com o catálogo baixado no aparelho, que não sabe de promoção. Devolve só
   * os que estão em promoção, com o mesmo `preco`/`preco_original` da busca.
   */
  async promocoes(params: {
    codprods: number[];
    codemp: number;
    codparc?: number;
  }) {
    const codtab = await this.repo.findCodtabDoCliente(params.codparc);
    const linhas = await this.repo.findPrecosPromocao({ ...params, codtab });

    return {
      produtos: linhas
        .map((l) => ({ codprod: Number(l.codprod), ...this.precos(l) }))
        .filter((p) => p.preco_original !== null),
    };
  }

  /**
   * Junta as unidades de venda (padrão + alternativas da TGFVOA), com preço e
   * saldo já convertidos. Uma consulta para a lista toda.
   */
  private async comUnidades<T extends ReturnType<ProductService['format']>>(
    produtos: T[],
  ) {
    const linhas = await this.repo.findUnidadesVenda({
      codprods: produtos.map((p) => p.codprod),
    });
    const agrupamento = new Map(
      produtos.map((p) => [p.codprod, p.agrupamento_minimo]),
    );
    const unidades = unidadesPorProduto(linhas, (c) => agrupamento.get(c) ?? null);

    return produtos.map((p) => ({
      ...p,
      unidades: (unidades.get(p.codprod) ?? []).map((u) =>
        naUnidade(u, p.preco, p.preco_original, p.disponivel),
      ),
    }));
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
      ...this.precos(p),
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

  private precos(p: Pick<ProdutoBusca, 'preco' | 'preco_promo'>) {
    // Sem preço de tabela o ERP recusaria o item; devolver 0 faria a tela
    // mostrar "R$ 0,00" como se fosse de graça.
    const tabela = Number(p.preco ?? 0) || null;
    const promo = Number(p.preco_promo ?? 0);
    // Promoção sem valor devolve o próprio preço de tabela; só conta abaixo.
    const emPromocao = tabela !== null && promo > 0 && promo < tabela;

    return {
      /**
       * O que o ERP vai cobrar: na promoção vigente, o preço promocional — o
       * pedido entra com o desconto dela (IGNOREDESCPROMOQTD 'False').
       */
      preco: emPromocao ? promo : tabela,
      /** Preço de tabela, para a tela riscar. Nulo fora de promoção. */
      preco_original: emPromocao ? tabela : null,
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

/**
 * Preço de 1 centavo é marcador do cadastro, não preço de venda: para a conta
 * de empresa o produto não aparece.
 */
function centavo(preco: number | null): boolean {
  return preco !== null && preco <= 0.01;
}

/** Medida em mm. Zero no ERP significa "não informado", não "mede zero". */
function medida(valor: number | null | undefined): number | null {
  const n = Number(valor ?? 0);
  return n > 0 ? n : null;
}

/**
 * Peso em kg.
 *
 * Descarta valores abaixo de 1 grama: o cadastro usa `0,00001` como marcador
 * de "não pesado", e mostrar isso na tela seria pior do que deixar em branco.
 */
function peso(valor: number | null | undefined): number | null {
  const n = Number(valor ?? 0);
  return n >= 0.001 ? n : null;
}
