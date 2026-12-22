import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ProductImageService } from '../product-image/product-image.service';
import { BuscaProdutosService, ProdutoEspelho } from '../catalogo-erp/busca-produtos.service';
import { CatalogoConfigService } from '../catalogo-erp/catalogo-config.service';
import { GruposLiberadosService } from '../catalogo-erp/grupos-liberados.service';
import {
  CatalogoErpService,
  EstoqueLocalErp,
  UnidadeVendaRow,
} from '../catalogo-erp/catalogo-erp.service';
import { palavrasDaBusca } from '../catalogo-erp/normalizar';
import { comErroAmigavel } from '../catalogo-erp/erro-erp';
import { naUnidade, unidadesPorProduto } from './unidades';

/** O que a busca e o detalhe precisam de cada produto. */
type ProdutoBase = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  marca: string | null;
  codvol: string | null;
  agrupmin: number | null;
  impoe_agrup: string | null;
};

/**
 * Consulta de produto e estoque — a aba de estoque do app e a loja.
 *
 * Tudo pela API Gateway (sem JSESSIONID):
 * - a lista de produtos vem do espelho no Postgres (`erp_produtos`, ver
 *   EspelhoProdutosService): pelo loadRecords a busca levava de 3,9 s a
 *   7,4 s por página;
 * - preço, saldo e unidades vêm ao vivo do ERP (loadRecords nas entidades
 *   padrão Excecao/TabelaPreco, Estoque e Produto/VolumeAlternativo);
 * - detalhe e similares, do ERP (loadRecords e `/v1/produtos/{cod}/alternativos`).
 *
 * Preço: o da tabela do cliente (TGFPAR.CODTAB), como o ERP guarda — preço
 * próprio da tabela ou o da tabela 0 com o percentual dela. Promoção e
 * negociação não entram na lista: as functions e tabelas de promoção eram da
 * Social (FC_GET_VLR_PROMO*, AD_TGFDESPRO), e o `/v1/precos/contextualizado`,
 * que traz as duas, leva ~2,3 s por produto. O pedido usa o contextualizado
 * (PedidoErpService), então o valor cobrado continua sendo o do ERP.
 *
 * Imagem vem do índice do bucket (ProductImageService), não do ERP.
 */
@Injectable()
export class ProductService {
  private readonly logger = new Logger(ProductService.name);

  /**
   * Caches em memória só para o que quase não muda (Map + TTL; o projeto não
   * tem Redis). Preço e saldo NUNCA são cacheados.
   *
   * - `codtabCache`: CODTAB por cliente, 5 min;
   * - `similaresCache`: CODPROD dos similares (TGFPAL) por produto, 30 min;
   * - `unidadesCache`: unidades de venda por produto, 30 min;
   * - `faixaCache`: faixa de códigos de cada grupo, 12 h.
   *
   * Falhas do ERP nunca entram em cache.
   */
  private readonly codtabCache = new Map<number, { at: number; codtab: number }>();
  private readonly codtabPending = new Map<number, Promise<number>>();
  private readonly CODTAB_TTL = 5 * 60 * 1000;
  private readonly MAX_CODTAB_CHAVES = 1_000;

  private readonly similaresCache = new Map<number, { at: number; codprods: number[] }>();
  private readonly SIMILARES_TTL = 30 * 60 * 1000;
  private readonly MAX_SIMILARES_CHAVES = 2_000;

  private readonly unidadesCache = new Map<number, { at: number; linhas: UnidadeVendaRow[] }>();
  private readonly unidadesPending = new Map<number, Promise<UnidadeVendaRow[]>>();
  private readonly UNIDADES_TTL = 30 * 60 * 1000;
  private readonly MAX_UNIDADES_CHAVES = 5_000;

  private readonly faixaCache = new Map<number, { at: number; faixa: { de: number; ate: number } | null }>();
  private readonly FAIXA_TTL = 12 * 60 * 60 * 1000;

  constructor(
    private readonly erp: CatalogoErpService,
    private readonly busca: BuscaProdutosService,
    private readonly config: CatalogoConfigService,
    private readonly imagens: ProductImageService,
    @Optional() private readonly grupos?: GruposLiberadosService,
  ) {}

  /**
   * Sem `termo` devolve a vitrine inteira, paginada — é o que alimenta a
   * rolagem infinita do grid. `proximo` é o cursor da página seguinte; nulo
   * significa que acabou.
   */
  search(params: Parameters<ProductService['buscarPagina']>[0]) {
    return comErroAmigavel(() => this.buscarPagina(params));
  }

  private async buscarPagina(params: {
    termo?: string;
    codemp: number;
    codparc?: number;
    codgrupoprod?: number;
    /** Só os produtos em promoção — a página de ofertas. */
    promocao?: boolean;
    depoisDe?: number;
    limit?: number;
    /** Catálogo público: não resolve tabela de preço nem consulta preço. */
    semPreco?: boolean;
    /** Catálogo público: não consulta saldo. */
    semSaldo?: boolean;
    /** Conta de empresa: esconde os produtos de 1 centavo (ver centavo). */
    esconderCentavo?: boolean;
    /** PDV: só a peça do código, marca exata e sem similares. */
    estrito?: boolean;
  }) {
    const codtab = params.semPreco ? null : await this.codtabDoCliente(params.codparc);
    const limit = params.limit ?? 40;

    // Com grupos liberados, a categoria vira a subárvore dela (pela árvore,
    // não pela máscara); sem lista, a faixa posicional de sempre.
    const grupoEm = params.codgrupoprod
      ? ((await this.grupos?.subarvore(params.codgrupoprod)) ?? undefined)
      : undefined;
    const faixa =
      params.codgrupoprod && !grupoEm ? await this.faixaDoGrupo(params.codgrupoprod) : null;
    // Categoria que não existe no ERP não filtra por nada: lista vazia.
    const produtos =
      params.codgrupoprod && !faixa && !grupoEm?.length
        ? []
        : // Promoção não tem fonte no ERP padrão sem o contextualizado (ver
          // o comentário da classe): a página de ofertas fica vazia.
          params.promocao
          ? []
          : await this.buscar(params.termo, {
              grupoDe: faixa?.de,
              grupoAte: faixa?.ate,
              grupoEm,
              depoisDe: params.depoisDe,
              limit,
              estrito: params.estrito,
            });

    const formatados = (
      await this.comPrecoESaldo(produtos, {
        codtab,
        codemp: params.codemp,
        semSaldo: params.semSaldo,
      })
    ).filter((p) => !params.esconderCentavo || !centavo(p.preco));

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
        produtos.length === limit ? Number(produtos[produtos.length - 1].codprod) : null,
      produtos: comUnidades.map((p) => ({
        ...p,
        // Nulo é o caso comum, não o erro — a tela precisa ter placeholder.
        imagem: capas.get(p.codprod) ?? null,
      })),
    };
  }

  /**
   * A busca no espelho, com as regras da busca antiga:
   * - código e referência exatos no topo da 1ª página (sem parar a busca);
   * - PDV (`estrito`): exato encontrado devolve só ele; palavra que é marca
   *   filtra pela marca; sem similares;
   * - com número no termo entram os similares (TGFPAL) do que bateu, no fim.
   */
  private async buscar(
    termo: string | undefined,
    o: {
      grupoDe?: number;
      grupoAte?: number;
      grupoEm?: number[];
      depoisDe?: number;
      limit: number;
      estrito?: boolean;
    },
  ): Promise<ProdutoEspelho[]> {
    const filtro = { grupoDe: o.grupoDe, grupoAte: o.grupoAte, grupoEm: o.grupoEm, depoisDe: o.depoisDe };
    const t = termo?.trim() ?? '';
    if (!t) return this.busca.vitrine(filtro, o.limit);

    const quantosExatos = o.depoisDe ? 0 : Math.min(10, o.limit - 1);
    const exatos = await this.busca.exatos(t, filtro, quantosExatos);
    if (o.estrito && exatos.length > 0) return exatos;

    const palavras = palavrasDaBusca(t);
    const marcas = o.estrito ? await this.busca.marcasEntre(palavras) : new Set<string>();
    const similares =
      !o.estrito && /\d/.test(t) ? await this.similaresDaBusca(t) : [];

    const geral = await this.busca.porPalavras(
      t,
      { marcas, similares },
      filtro,
      o.limit - exatos.length,
    );
    return [...exatos, ...geral];
  }

  /** Similares (1º e 2º nível da TGFPAL) do que bate com o termo. */
  private async similaresDaBusca(termo: string): Promise<number[]> {
    const batem = await this.busca.codigosQueBatem(termo, 200);
    if (!batem.length) return [];
    return this.erp.similaresDe(batem);
  }

  findOne(params: Parameters<ProductService['detalhe']>[0]) {
    return comErroAmigavel(() => this.detalhe(params));
  }

  private async detalhe(params: {
    codprod: number;
    codemp: number;
    codparc?: number;
    /** Catálogo público: não resolve tabela de preço nem consulta preço. */
    semPreco?: boolean;
    /** Catálogo público: não consulta saldo nem estoque por local. */
    semSaldo?: boolean;
    /** Conta de empresa: esconde os produtos de 1 centavo (ver centavo). */
    esconderCentavo?: boolean;
  }) {
    const codtab = params.semPreco ? null : await this.codtabDoCliente(params.codparc);

    const produto = await this.erp.detalhe(params.codprod);
    if (!produto) throw new NotFoundException('Produto não encontrado');
    // Produto de grupo fora da lista liberada não existe para a loja.
    const permitidos = await this.grupos?.permitidos();
    if (permitidos && !permitidos.has(Number(produto.codgrupoprod))) {
      throw new NotFoundException('Produto não encontrado');
    }

    const [base] = await this.comPrecoESaldo([produto], {
      codtab,
      codemp: params.codemp,
      semSaldo: params.semSaldo,
    });
    if (params.esconderCentavo && centavo(base.preco)) {
      throw new NotFoundException('Produto não encontrado');
    }

    const [locais, galeria, [formatado]] = await Promise.all([
      params.semSaldo
        ? Promise.resolve<EstoqueLocalErp[]>([])
        : this.config
            .locaisVenda()
            .then((l) => this.erp.estoquePorLocal(params.codprod, params.codemp, l)),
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
       * Medidas e pesos do cadastro do ERP. As chaves vão sempre, mesmo
       * vazias: a tela mostra os rótulos em todo produto.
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
   * Similares do produto (TGFPAL) — a lista do painel "Produtos alternativos"
   * do ERP, pelo REST. Só os ativos de revenda (os do espelho).
   */
  findSimilares(params: Parameters<ProductService['similares']>[0]) {
    return comErroAmigavel(() => this.similares(params));
  }

  private async similares(params: {
    codprod: number;
    codemp: number;
    codparc?: number;
    semPreco?: boolean;
    /** Conta de empresa: esconde os produtos de 1 centavo (ver centavo). */
    esconderCentavo?: boolean;
  }) {
    const guardado = this.similaresCache.get(params.codprod);
    let codigos =
      guardado && Date.now() - guardado.at < this.SIMILARES_TTL ? guardado.codprods : undefined;

    // Produto já verificado sem similares: nenhuma ida ao ERP.
    if (codigos && codigos.length === 0) return { produtos: [] };

    if (!codigos) {
      codigos = await this.erp.alternativos(params.codprod);
      guardarLimitado(
        this.similaresCache,
        params.codprod,
        { at: Date.now(), codprods: codigos },
        this.MAX_SIMILARES_CHAVES,
      );
      if (!codigos.length) return { produtos: [] };
    }

    const codtab = params.semPreco ? null : await this.codtabDoCliente(params.codparc);
    const itens = await this.busca.porCodprods(codigos, 100);

    const formatados = (
      await this.comPrecoESaldo(itens, { codtab, codemp: params.codemp })
    ).filter((p) => !params.esconderCentavo || !centavo(p.preco));
    if (formatados.length === 0) return { produtos: [] };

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

  /** Só os códigos dos similares (TGFPAL), para conferência no carrinho. */
  async findCodigosSimilares(codprod: number) {
    const codigos = await comErroAmigavel(() => this.erp.codigosSimilares(codprod));
    return { codigos };
  }

  /**
   * Dos produtos informados, os que estão em promoção para o cliente.
   *
   * Sempre vazio: a promoção vinha das functions e tabelas da Social
   * (FC_GET_VLR_PROMO_SOCIAL, AD_TGFDESPRO), que não existem no ERP padrão, e
   * o `/v1/precos/contextualizado` leva ~2,3 s por produto (a tela manda até
   * 100). O preço com promoção e negociação é aplicado no pedido.
   */
  async promocoes(_params: { codprods: number[]; codemp: number; codparc?: number }) {
    return { produtos: [] as { codprod: number; preco: number | null; preco_original: number | null }[] };
  }

  /** Faixa de códigos da subárvore de um grupo (ver faixaDoGrupo). */
  private async faixaDoGrupo(codgrupoprod: number) {
    const guardada = this.faixaCache.get(codgrupoprod);
    if (guardada && Date.now() - guardada.at < this.FAIXA_TTL) return guardada.faixa;
    const grupo = await this.erp.grupo(codgrupoprod);
    const faixa = grupo ? faixaDoGrupo(grupo.codgrupoprod, grupo.grau) : null;
    guardarLimitado(this.faixaCache, codgrupoprod, { at: Date.now(), faixa }, 1_000);
    return faixa;
  }

  /** CODTAB do cliente, com cache curto e coalescência de chamadas. */
  private async codtabDoCliente(codparc?: number): Promise<number> {
    if (!codparc) return 0;

    const guardado = this.codtabCache.get(codparc);
    if (guardado && Date.now() - guardado.at < this.CODTAB_TTL) return guardado.codtab;

    const emCurso = this.codtabPending.get(codparc);
    if (emCurso) return emCurso;

    const carga = this.erp.codtabDoCliente(codparc).then((codtab) => {
      guardarLimitado(
        this.codtabCache,
        codparc,
        { at: Date.now(), codtab },
        this.MAX_CODTAB_CHAVES,
      );
      return codtab;
    });

    this.codtabPending.set(codparc, carga);
    try {
      return await carga;
    } finally {
      this.codtabPending.delete(codparc);
    }
  }

  /** Preço da tabela do cliente e saldo, ao vivo, para a página inteira. */
  private async comPrecoESaldo(
    produtos: ProdutoBase[],
    o: { codtab: number | null; codemp: number; semSaldo?: boolean },
  ) {
    if (!produtos.length) return [];
    const ids = produtos.map((p) => Number(p.codprod));
    const precos =
      o.codtab === null ? new Map<number, number>() : await this.erp.precosDoCliente(o.codtab, ids);
    const saldo = o.semSaldo
      ? null
      : await this.erp.disponivel(ids, o.codemp, await this.config.locaisVenda());
    return produtos.map((p) =>
      this.format(p, o.codtab === null ? null : (precos.get(Number(p.codprod)) ?? null), saldo),
    );
  }

  /**
   * Junta as unidades de venda (padrão + alternativas), com preço e saldo
   * convertidos. Busca no ERP só os produtos ainda fora do cache.
   */
  private async comUnidades<T extends ReturnType<ProductService['format']>>(produtos: T[]) {
    if (produtos.length === 0) return [];

    const linhas = await this.unidadesDosProdutos(produtos.map((p) => p.codprod));
    const agrupamento = new Map(produtos.map((p) => [p.codprod, p.agrupamento_minimo]));
    const unidades = unidadesPorProduto(linhas, (c) => agrupamento.get(c) ?? null);

    return produtos.map((p) => ({
      ...p,
      unidades: (unidades.get(p.codprod) ?? []).map((u) =>
        naUnidade(u, p.preco, p.preco_original, p.disponivel),
      ),
    }));
  }

  private async unidadesDosProdutos(codprods: number[]): Promise<UnidadeVendaRow[]> {
    const unicos = [...new Set(codprods)];
    if (unicos.length === 0) return [];

    const agora = Date.now();
    const linhas: UnidadeVendaRow[] = [];
    const promessasEmCurso: Promise<UnidadeVendaRow[]>[] = [];
    const faltando: number[] = [];

    for (const codprod of unicos) {
      const guardado = this.unidadesCache.get(codprod);
      if (guardado && agora - guardado.at < this.UNIDADES_TTL) {
        linhas.push(...guardado.linhas);
        continue;
      }
      const emCurso = this.unidadesPending.get(codprod);
      if (emCurso) {
        promessasEmCurso.push(emCurso);
        continue;
      }
      faltando.push(codprod);
    }

    let lotePromise: Promise<Map<number, UnidadeVendaRow[]>> | null = null;
    if (faltando.length > 0) {
      const lote = this.carregarUnidades(faltando);
      lotePromise = lote;
      for (const codprod of faltando) {
        const derivada = lote.then((porProd) => porProd.get(codprod) ?? []);
        derivada.catch(() => undefined);
        this.unidadesPending.set(codprod, derivada);
      }
      lote
        .finally(() => {
          for (const codprod of faltando) this.unidadesPending.delete(codprod);
        })
        .catch(() => undefined);
    }

    const [novasPorProd, deEmCurso] = await Promise.all([
      lotePromise,
      promessasEmCurso.length > 0
        ? Promise.all(promessasEmCurso)
        : Promise.resolve([] as UnidadeVendaRow[][]),
    ]);

    if (novasPorProd) {
      for (const codprod of faltando) linhas.push(...(novasPorProd.get(codprod) ?? []));
    }
    for (const grupo of deEmCurso) linhas.push(...grupo);

    return linhas;
  }

  private async carregarUnidades(codprods: number[]): Promise<Map<number, UnidadeVendaRow[]>> {
    const linhas = await this.erp.unidades(codprods);
    const porProd = new Map<number, UnidadeVendaRow[]>(codprods.map((c) => [c, []]));
    for (const l of linhas) {
      const codprod = Number(l.codprod);
      const lista = porProd.get(codprod);
      if (lista) lista.push(l);
      else porProd.set(codprod, [l]);
    }
    const agora = Date.now();
    for (const [codprod, itens] of porProd) {
      guardarLimitado(
        this.unidadesCache,
        codprod,
        { at: agora, linhas: itens },
        this.MAX_UNIDADES_CHAVES,
      );
    }
    return porProd;
  }

  private format(p: ProdutoBase, precoTabela: number | null, saldo: Map<number, number> | null) {
    const agrupamento = Number(p.agrupmin ?? 1);
    const codprod = Number(p.codprod);

    return {
      codprod,
      descrprod: p.descrprod?.trim() ?? null,
      referencia: p.referencia?.trim() || null,
      marca: p.marca?.trim() || null,
      unidade: p.codvol?.trim() || null,
      disponivel: saldo ? (saldo.get(codprod) ?? 0) : 0,
      // Sem preço de tabela o ERP recusaria o item; devolver 0 faria a tela
      // mostrar "R$ 0,00" como se fosse de graça.
      preco: precoTabela && precoTabela > 0 ? precoTabela : null,
      /** Preço de tabela riscado na promoção; sem fonte de promoção, nulo. */
      preco_original: null as number | null,
      /**
       * Quantidade mínima e o salto entre quantidades. O ERP recusa o pedido
       * inteiro com "deve ser negociado em múltiplos de X" — a tela trava o
       * campo antes.
       */
      agrupamento_minimo: p.impoe_agrup === 'S' && agrupamento > 1 ? agrupamento : null,
    };
  }

  private formatLocal(l: EstoqueLocalErp) {
    return {
      codemp: Number(l.codemp ?? 0),
      empresa: l.nomeempresa?.trim() ?? null,
      codlocal: Number(l.codlocal ?? 0),
      local: l.descrlocal?.trim() ?? null,
      estoque: Number(l.estoque ?? 0),
      reservado: Number(l.reservado ?? 0),
      disponivel: Number(l.disponivel ?? 0),
      // Vinha do AD_DHALTEST, campo da Social: não existe no ERP padrão.
      atualizado_em: null as string | null,
    };
  }
}

/**
 * Faixa de códigos que cobre a subárvore de um grupo.
 *
 * O código do TGFGRU é posicional e alinhado à direita: 3 dígitos do
 * analítico (GRAU 4), 2 do GRAU 3, 2 do GRAU 2 e o resto do GRAU 1. Como o
 * filho repete o prefixo do pai, a subárvore é [código, código + salto − 1],
 * com salto de 1, 10^3, 10^5 e 10^7 para os graus 4, 3, 2 e 1.
 */
export function faixaDoGrupo(codgrupoprod: number, grau: number | null) {
  const g = Number(grau ?? 4);
  const salto = g >= 4 ? 1 : Math.pow(10, 3 + 2 * (3 - g));
  return { de: codgrupoprod, ate: codgrupoprod + salto - 1 };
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

/** Peso em kg; abaixo de 1 grama é o marcador de "não pesado" do cadastro. */
function peso(valor: number | null | undefined): number | null {
  const n = Number(valor ?? 0);
  return n >= 0.001 ? n : null;
}

/** Reinsere no fim (ordem de inserção do Map) e descarta a chave mais antiga. */
function guardarLimitado<K, V>(mapa: Map<K, V>, chave: K, valor: V, limite: number) {
  mapa.delete(chave);
  mapa.set(chave, valor);
  while (mapa.size > limite) {
    const maisAntiga = mapa.keys().next().value as K;
    mapa.delete(maisAntiga);
  }
}
