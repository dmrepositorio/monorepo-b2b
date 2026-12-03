import { HttpException, Injectable, Logger } from '@nestjs/common';
import { ProductService } from '../product/product.service';

type UnidadeSemPreco<U> = Omit<U, 'preco' | 'preco_original'>;
type ProdutoSemPreco<T> = Omit<T, 'preco' | 'preco_original' | 'unidades'> &
  (T extends { unidades: Array<infer U> }
    ? { unidades: UnidadeSemPreco<U>[] }
    : T extends { unidades?: Array<infer U> }
      ? { unidades?: UnidadeSemPreco<U>[] }
      : object);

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

type ProductSearchResult = Awaited<ReturnType<ProductService['search']>>;
type PublicSearchProduct = ProdutoSemSaldo<
  ProdutoSemPreco<ProductSearchResult['produtos'][number]>
>;
type PublicSearchResult = Omit<ProductSearchResult, 'codtab' | 'produtos'> & {
  produtos: PublicSearchProduct[];
};

/**
 * Catálogo aberto — o que o visitante vê antes de entrar (sem preço e sem saldo).
 *
 * Preço e saldo de estoque só existem para usuário autenticado. Aqui isso é
 * garantido em dois pontos, de propósito:
 *
 *   1. a consulta nem chama o `SNK_PRECO` (`semPreco`) nem consulta `TGFEST`
 *      (`semSaldo` na busca), porque com CODTAB 0 ela devolveria o preço base
 *      e a subconsulta de estoque seria calculada no Oracle só para ser
 *      descartada aqui;
 *   2. `preco`, `preco_original`, `codtab` e os campos de saldo (`disponivel`,
 *      `unidades[].disponivel`, `estoque_por_local`) são **removidos** do objeto,
 *      em vez de irem nulos ou zerados, para não existir o campo no JSON nem no
 *      HTML renderizado no servidor (e zero leria como "sem estoque").
 *
 * Em `search()`, a rota é pública (vitrine da home, categorias, ofertas e
 * sugestões de busca), então cada visitante disparava consultas no ERP sem
 * cache (B2B-36). Como a resposta pública é agnóstica a usuário/tenant e já
 * sanitizada sem preço/saldo, mantemos cache curto em memória no padrão do
 * `ProductGroupService` (B2B-7):
 *
 * - TTL curto de 5 minutos (catálogo/ofertas refletem rápido);
 * - Promise compartilhada em voo por chave (deduplica acessos simultâneos);
 * - erro/timeout nunca entra em cache;
 * - se o ERP falhar com 5xx/timeout e houver valor vencido de até 1h para a
 *   mesma chave, serve o vencido com `warn` (sem renovar o prazo); sem valor
 *   aproveitável, o erro sobe como antes (504 amigável);
 * - máximo de 200 chaves com descarte LRU (evita crescimento ilimitado de
 *   memória por querystrings arbitrárias).
 *
 * Busca por placa também fica de fora: ela custa por consulta e é benefício de
 * cliente, não isca de vitrine.
 */
@Injectable()
export class PublicCatalogService {
  private readonly logger = new Logger(PublicCatalogService.name);
  private readonly cache = new Map<
    string,
    { at: number; valor: PublicSearchResult }
  >();
  private readonly pending = new Map<string, Promise<PublicSearchResult>>();
  private readonly TTL = 5 * 60 * 1000;
  private readonly STALE_TTL = 60 * 60 * 1000;
  private readonly MAX_CHAVES = 200;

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
  }): Promise<PublicSearchResult> {
    const codemp = params.codemp ?? this.codempPadrao;
    const chave = this.chaveBusca(params, codemp);

    const guardado = this.cache.get(chave);
    if (guardado && Date.now() - guardado.at < this.TTL) {
      // Mantém a chave aquecida (LRU) sem estender o prazo original (`at`).
      this.cache.delete(chave);
      this.cache.set(chave, guardado);
      return guardado.valor;
    }

    const emCurso = this.pending.get(chave);
    if (emCurso) return emCurso;

    const carga = this.carregarBusca(chave, {
      termo: params.termo,
      codemp,
      codgrupoprod: params.codgrupoprod,
      promocao: params.promocao,
      depoisDe: params.depoisDe,
      limit: params.limit,
    });
    this.pending.set(chave, carga);
    try {
      return await carga;
    } finally {
      this.pending.delete(chave);
    }
  }

  private chaveBusca(
    params: {
      termo?: string;
      codgrupoprod?: number;
      promocao?: boolean;
      depoisDe?: number;
      limit?: number;
    },
    codemp: number,
  ): string {
    return JSON.stringify([
      codemp,
      (params.termo ?? '').trim().toUpperCase(),
      params.codgrupoprod ?? null,
      Boolean(params.promocao),
      params.depoisDe ?? null,
      params.limit ?? 40,
    ]);
  }

  private async carregarBusca(
    chave: string,
    filtro: {
      termo?: string;
      codemp: number;
      codgrupoprod?: number;
      promocao?: boolean;
      depoisDe?: number;
      limit?: number;
    },
  ): Promise<PublicSearchResult> {
    try {
      const { codtab: _codtab, produtos, ...resto } =
        await this.productService.search({
          termo: filtro.termo,
          codemp: filtro.codemp,
          codgrupoprod: filtro.codgrupoprod,
          promocao: filtro.promocao,
          depoisDe: filtro.depoisDe,
          limit: filtro.limit,
          semPreco: true,
          semSaldo: true,
        });

      const valor: PublicSearchResult = {
        ...resto,
        produtos: produtos.map((p) => this.semSaldo(this.semPreco(p))),
      };
      this.guardarBusca(chave, valor);
      return valor;
    } catch (err) {
      if (this.ehErroTransitorio(err)) {
        const vencido = this.cache.get(chave);
        if (vencido) {
          if (Date.now() - vencido.at < this.STALE_TTL) {
            this.logger.warn(
              `catalogo publico (codemp=${filtro.codemp}): ERP falhou (${(err as Error)?.message ?? err}); servindo cache vencido de ${new Date(vencido.at).toISOString()}`,
            );
            return vencido.valor;
          }
          this.cache.delete(chave);
        }
      }
      throw err;
    }
  }

  private ehErroTransitorio(err: unknown): boolean {
    return !(err instanceof HttpException) || err.getStatus() >= 500;
  }

  /** Reinsere no fim (ordem de inserção do Map) e corta a menos recente. */
  private guardarBusca(chave: string, valor: PublicSearchResult) {
    this.cache.delete(chave);
    this.cache.set(chave, { at: Date.now(), valor });
    while (this.cache.size > this.MAX_CHAVES) {
      const maisAntiga = this.cache.keys().next().value as string;
      this.cache.delete(maisAntiga);
    }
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
    U extends { preco?: number | null; preco_original?: number | null },
    T extends {
      preco?: number | null;
      preco_original?: number | null;
      unidades?: U[];
    },
  >(produto: T): ProdutoSemPreco<T> {
    const { preco: _preco, preco_original: _original, unidades, ...resto } =
      produto;

    if (!Array.isArray(unidades)) {
      return resto as ProdutoSemPreco<T>;
    }

    return {
      ...resto,
      unidades: unidades.map(
        ({ preco: _uPreco, preco_original: _uOriginal, ...unidade }) => unidade,
      ),
    } as ProdutoSemPreco<T>;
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
