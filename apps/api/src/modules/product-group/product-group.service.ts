import { Injectable, Logger, Optional } from '@nestjs/common';
import { BuscaProdutosService } from '../catalogo-erp/busca-produtos.service';
import { comAncestrais, GruposLiberadosService } from '../catalogo-erp/grupos-liberados.service';
import {
  CatalogoErpService,
  GrupoProdutoErp as GrupoProduto,
} from '../catalogo-erp/catalogo-erp.service';

type ListaGrupos = { grau: number; categorias: Categoria[] };
type Categoria = { nome: string; codigos: number[]; codigo: number };

/**
 * Categorias de produto — o carrossel da home e o filtro da busca.
 *
 * A árvore do TGFGRU tem 9.342 nós em 4 níveis, e cada nível significa uma
 * coisa diferente:
 *
 *   GRAU 1 (15 nós)    linha de veículo: LINHA LEVE, LINHA PESADA, LINHA MOTO
 *   GRAU 2 (80 nomes)  categoria de peça: FREIOS, INJEÇÃO ELETRÔNICA, CÂMBIO
 *   GRAU 3 (316)       subcategoria: SISTEMAS DE INJEÇÃO
 *   GRAU 4 (8.851)     analítico, onde o produto pendura: PLUG ELETRÔNICO
 *
 * O nível 2 é o que o catálogo exibe, e é o padrão daqui. Ele repete por linha
 * (ACESSÓRIOS existe embaixo de cada uma das 8 linhas), então a listagem
 * agrupa por nome e devolve os códigos juntos — é isso que deixa a tela
 * mostrar "Acessórios" uma vez e ainda filtrar todas as linhas.
 *
 * A rota é pública (carrossel da home), então cada visitante disparava a
 * consulta no ERP — e ela já estourou os 60s do axios (B2B-7). A lista muda
 * pouco, então o resultado agrupado fica em memória no mesmo padrão do
 * BrandService (Map+TTL de 12h, Promise compartilhada enquanto carrega,
 * enche na primeira chamada e não no boot; o projeto não tem Redis).
 *
 * - Falha não entra no cache: a próxima requisição tenta de novo.
 * - Se o ERP falhar e houver valor vencido da mesma chave, devolve o vencido
 *   em vez do erro (com `warn`). Sem valor, o erro sobe como antes (504).
 * - `codgrupai` vem livre do query string, então o Map guarda no máximo
 *   200 chaves; ao passar, sai a mais antiga.
 */
@Injectable()
export class ProductGroupService {
  private readonly logger = new Logger(ProductGroupService.name);
  private readonly cache = new Map<string, { at: number; valor: ListaGrupos }>();
  private readonly pending = new Map<string, Promise<ListaGrupos>>();
  private readonly TTL = 12 * 60 * 60 * 1000;
  private readonly MAX_CHAVES = 200;

  constructor(
    private readonly erp: CatalogoErpService,
    @Optional() private readonly liberados?: GruposLiberadosService,
    @Optional() private readonly busca?: BuscaProdutosService,
  ) {}

  async list(params: {
    grau?: number;
    codgrupai?: number;
    somenteCatalogo?: boolean;
  }): Promise<ListaGrupos> {
    const grau = params.grau ?? 2;
    // A lista de grupos liberados entra na chave: mudou a lista, muda o cache.
    const lista =
      params.somenteCatalogo === false ? null : ((await this.liberados?.liberados()) ?? null);
    const chave = `${grau}|${params.codgrupai ?? ''}|${params.somenteCatalogo ?? ''}|${lista?.join(',') ?? ''}`;

    const guardado = this.cache.get(chave);
    if (guardado && Date.now() - guardado.at < this.TTL) return guardado.valor;

    const emCurso = this.pending.get(chave);
    if (emCurso) return emCurso;

    const carga = this.carregar(chave, {
      grau,
      codgrupai: params.codgrupai,
      somenteCatalogo: params.somenteCatalogo,
    });
    this.pending.set(chave, carga);
    try {
      return await carga;
    } finally {
      this.pending.delete(chave);
    }
  }

  private async carregar(
    chave: string,
    filtro: { grau: number; codgrupai?: number; somenteCatalogo?: boolean },
  ): Promise<ListaGrupos> {
    try {
      const grupos =
        filtro.somenteCatalogo !== false && this.liberados && (await this.liberados.liberados())
          ? await this.gruposLiberados(filtro)
          : await this.erp.grupos(filtro);
      const valor = { grau: filtro.grau, categorias: this.agrupar(grupos) };
      this.guardar(chave, valor);
      return valor;
    } catch (err) {
      const vencido = this.cache.get(chave);
      if (!vencido) throw err;
      this.logger.warn(
        `categorias [${chave}]: ERP falhou (${(err as Error)?.message ?? err}); servindo cache vencido de ${new Date(vencido.at).toISOString()}`,
      );
      return vencido.valor;
    }
  }

  /**
   * Com grupos liberados: os nós do grau pedido dentro da lista (com a
   * subárvore) que têm produto no espelho, embaixo deles ou neles mesmos.
   * Sai da árvore, não da regra `LINHA %` nem da máscara do código.
   */
  private async gruposLiberados(filtro: { grau: number; codgrupai?: number }) {
    const liberados = this.liberados as GruposLiberadosService;
    const [permitidos, nos, comProduto] = await Promise.all([
      liberados.permitidos(),
      liberados.arvore(),
      this.busca?.gruposComProduto() ?? Promise.resolve([]),
    ]);
    const temProduto = comAncestrais(nos, comProduto);
    return nos.filter(
      (n) =>
        n.grau === filtro.grau &&
        (filtro.codgrupai === undefined || n.codgrupai === filtro.codgrupai) &&
        !!permitidos?.has(n.codgrupoprod) &&
        temProduto.has(n.codgrupoprod),
    );
  }

  /** Reinsere no fim (ordem de inserção do Map) e corta a mais antiga. */
  private guardar(chave: string, valor: ListaGrupos) {
    this.cache.delete(chave);
    this.cache.set(chave, { at: Date.now(), valor });
    while (this.cache.size > this.MAX_CHAVES) {
      const maisAntiga = this.cache.keys().next().value as string;
      this.cache.delete(maisAntiga);
    }
  }

  /**
   * Junta os nós de mesmo nome numa categoria só.
   *
   * `codigos` vai plural de propósito: a busca aceita um código por vez, então
   * a tela que quiser "Acessórios de todas as linhas" precisa saber que são
   * vários nós.
   */
  private agrupar(grupos: GrupoProduto[]): Categoria[] {
    const porNome = new Map<string, Categoria>();

    for (const g of grupos) {
      const nome = g.descrgrupoprod?.trim();
      if (!nome) continue;

      const codigo = Number(g.codgrupoprod);
      const atual = porNome.get(nome);

      if (atual) atual.codigos.push(codigo);
      else porNome.set(nome, { nome, codigo, codigos: [codigo] });
    }

    return [...porNome.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  }
}
