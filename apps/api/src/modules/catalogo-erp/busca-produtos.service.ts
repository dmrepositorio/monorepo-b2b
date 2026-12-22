import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { origemGateway } from '../erp-gateway/vendedores-gateway.service';
import { escaparLike, limparCodigo, normalizar, palavrasDaBusca } from './normalizar';

/** Produto como sai do espelho (`erp_produtos`). */
export type ProdutoEspelho = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  marca: string | null;
  codvol: string | null;
  agrupmin: number | null;
  impoe_agrup: string;
  preco_base: number | null;
  codgrupoprod: number | null;
  codigos: string;
};

export type FiltroBusca = {
  grupoDe?: number;
  grupoAte?: number;
  /** Grupos exatos (subárvore resolvida pela árvore); tem precedência sobre a faixa. */
  grupoEm?: number[];
  depoisDe?: number;
};

const MAX_INT = 2_147_483_647;

const COLUNAS = Prisma.sql`codprod, descrprod, referencia, marca, codvol,
  agrupmin::float8 AS agrupmin, CASE WHEN impoe_agrup THEN 'S' ELSE 'N' END AS impoe_agrup,
  preco_base::float8 AS preco_base, codgrupoprod, codigos`;

const like = (v: string) => `%${escaparLike(v)}%`;

/**
 * Busca de produto no espelho do Postgres (ver EspelhoProdutosService): as
 * mesmas regras da busca antiga no Oracle, sem ida ao ERP.
 *
 * - Cada palavra (sem acento e sem conectivo) precisa estar na descrição,
 *   marca, referência ou ref. do fornecedor; se tem número, vale também
 *   achar nos códigos (referência, fornecedor e barras) sem pontuação.
 * - Ordem por relevância: 0 = descrição começa com a 1ª palavra e tem todas;
 *   1 = descrição tem todas; 2 = casou por marca ou código; 3 = só similar.
 *   Dentro do nível, a descrição; o CODPROD desempata e é o cursor.
 */
@Injectable()
export class BuscaProdutosService {
  constructor(private readonly prisma: PrismaService) {}

  private origem(): string | null {
    return origemGateway();
  }

  /** Vitrine (sem termo): tudo por CODPROD, com cursor. */
  async vitrine(f: FiltroBusca, limit: number): Promise<ProdutoEspelho[]> {
    const origem = this.origem();
    if (!origem) return [];
    return this.prisma.$queryRaw<ProdutoEspelho[]>`
      SELECT ${COLUNAS} FROM erp_produtos
       WHERE origem = ${origem} ${this.grupo(f)}
         ${f.depoisDe ? Prisma.sql`AND codprod > ${f.depoisDe}` : Prisma.empty}
       ORDER BY codprod LIMIT ${limit}`;
  }

  /** Código (CODPROD) ou referência exatos, por CODPROD. */
  async exatos(termo: string, f: FiltroBusca, limit: number): Promise<ProdutoEspelho[]> {
    const origem = this.origem();
    if (!origem || limit <= 0) return [];
    return this.prisma.$queryRaw<ProdutoEspelho[]>`
      SELECT ${COLUNAS} FROM erp_produtos
       WHERE origem = ${origem} AND ${condExata(termo)} ${this.grupo(f)}
       ORDER BY codprod LIMIT ${limit}`;
  }

  /** Das palavras, as que são exatamente uma marca cadastrada. */
  async marcasEntre(palavras: string[]): Promise<Set<string>> {
    const origem = this.origem();
    if (!origem || !palavras.length) return new Set();
    const linhas = await this.prisma.$queryRaw<{ marca_norm: string }[]>`
      SELECT DISTINCT marca_norm FROM erp_produtos
       WHERE origem = ${origem} AND marca_norm IN (${Prisma.join(palavras)})`;
    return new Set(linhas.map((l) => l.marca_norm));
  }

  /** CODPROD que batem com a busca ou com o código exato (para os similares). */
  async codigosQueBatem(termo: string, limite = 200): Promise<number[]> {
    const origem = this.origem();
    if (!origem) return [];
    const palavras = palavrasDaBusca(termo);
    const linhas = await this.prisma.$queryRaw<{ codprod: number }[]>`
      SELECT codprod FROM erp_produtos
       WHERE origem = ${origem}
         AND ((${condPalavras(palavras, new Set())}) OR ${condExata(termo)})
       ORDER BY codprod LIMIT ${limite}`;
    return linhas.map((l) => Number(l.codprod));
  }

  /**
   * Busca por palavras, fora os exatos, na ordem de relevância. `similares`
   * entram no nível 3 quando não batem sozinhos.
   */
  async porPalavras(
    termo: string,
    opcoes: { marcas: Set<string>; similares: number[] },
    f: FiltroBusca,
    limit: number,
  ): Promise<ProdutoEspelho[]> {
    const origem = this.origem();
    if (!origem || limit <= 0) return [];
    const palavras = palavrasDaBusca(termo);
    if (!palavras.length) return [];
    const bate = condPalavras(palavras, opcoes.marcas);
    const similares = opcoes.similares.filter((n) => Number.isInteger(n) && n > 0 && n <= MAX_INT);
    const comSimilares = similares.length
      ? Prisma.sql`OR codprod IN (${Prisma.join(similares)})`
      : Prisma.empty;
    const naDescricao = palavras.filter((w) => !opcoes.marcas.has(w));
    const nivel = naDescricao.length
      ? Prisma.sql`CASE
          WHEN descr_norm LIKE ${`${escaparLike(naDescricao[0])}%`} AND ${todasNaDescricao(naDescricao)} THEN 0
          WHEN ${todasNaDescricao(naDescricao)} THEN 1
          ${similares.length ? Prisma.sql`WHEN NOT (${bate}) THEN 3` : Prisma.empty}
          ELSE 2 END`
      : Prisma.sql`0`;

    return this.prisma.$queryRaw<ProdutoEspelho[]>`
      WITH c AS (
        SELECT ${COLUNAS}, descr_norm, ${nivel} AS nivel
          FROM erp_produtos
         WHERE origem = ${origem}
           AND ((${bate}) ${comSimilares})
           AND NOT ${condExata(termo)} ${this.grupo(f)}
      )
      SELECT * FROM c
       ${
         f.depoisDe
           ? Prisma.sql`WHERE (nivel, descr_norm, codprod) >
               (SELECT x.nivel, x.descr_norm, x.codprod FROM c x WHERE x.codprod = ${f.depoisDe})`
           : Prisma.empty
       }
       ORDER BY nivel, descr_norm, codprod
       LIMIT ${limit}`;
  }

  /** Estes produtos (ativos de revenda), na ordem da descrição. */
  /** Grupos que têm produto no espelho (para a lista de categorias). */
  async gruposComProduto(): Promise<number[]> {
    const origem = this.origem();
    if (!origem) return [];
    const linhas = await this.prisma.$queryRaw<{ codgrupoprod: number }[]>`
      SELECT DISTINCT codgrupoprod FROM erp_produtos
       WHERE origem = ${origem} AND codgrupoprod IS NOT NULL`;
    return linhas.map((l) => Number(l.codgrupoprod));
  }

  async porCodprods(codprods: number[], limit = 100): Promise<ProdutoEspelho[]> {
    const origem = this.origem();
    const ids = [...new Set(codprods)].filter((n) => Number.isInteger(n) && n > 0 && n <= MAX_INT);
    if (!origem || !ids.length) return [];
    return this.prisma.$queryRaw<ProdutoEspelho[]>`
      SELECT ${COLUNAS} FROM erp_produtos
       WHERE origem = ${origem} AND codprod IN (${Prisma.join(ids)})
       ORDER BY descr_norm, codprod LIMIT ${limit}`;
  }

  /** Cada MARCA com a contagem de produtos ativos de revenda. */
  async marcas(): Promise<{ nome: string; produtos: number }[]> {
    const origem = this.origem();
    if (!origem) return [];
    const linhas = await this.prisma.$queryRaw<{ nome: string; produtos: bigint | number }[]>`
      SELECT TRIM(marca) AS nome, COUNT(*) AS produtos FROM erp_produtos
       WHERE origem = ${origem} AND TRIM(COALESCE(marca, '')) <> ''
       GROUP BY TRIM(marca)
       ORDER BY COUNT(*) DESC, TRIM(marca)`;
    return linhas.map((l) => ({ nome: l.nome, produtos: Number(l.produtos) }));
  }

  /**
   * Produtos cuja referência é o código do fabricante, ou ele com o prefixo
   * de 2 a 8 letras que a Social põe na frente (BOF000ZS0210). Cada grupo
   * devolve a `chave` dele; o mesmo produto fica com o primeiro grupo.
   */
  async porReferencias(
    grupos: { chave: string; codigos: string[] }[],
  ): Promise<(ProdutoEspelho & { chave: string })[]> {
    const origem = this.origem();
    const comCodigos = grupos
      .map((g) => ({
        chave: g.chave,
        codigos: g.codigos
          .map((c) => c.toUpperCase().replace(/[^A-Z0-9.-]/g, ''))
          .filter(Boolean),
      }))
      .filter((g) => g.codigos.length > 0);
    if (!origem || !comCodigos.length) return [];
    const pares = comCodigos.flatMap((g, i) => g.codigos.map((c) => ({ ordem: i, chave: g.chave, codigo: c })));
    const valores = pares.map((p) => Prisma.sql`(${p.ordem}::int, ${p.chave}::text, ${p.codigo}::text)`);
    return this.prisma.$queryRaw<(ProdutoEspelho & { chave: string })[]>`
      WITH alvo(ordem, chave, codigo) AS (VALUES ${Prisma.join(valores)})
      SELECT DISTINCT ON (p.codprod) ${Prisma.raw(
        'p.codprod, p.descrprod, p.referencia, p.marca, p.codvol, p.agrupmin::float8 AS agrupmin, ' +
          "CASE WHEN p.impoe_agrup THEN 'S' ELSE 'N' END AS impoe_agrup, " +
          'p.preco_base::float8 AS preco_base, p.codgrupoprod, p.codigos',
      )}, a.chave
        FROM erp_produtos p
        JOIN alvo a
          ON TRIM(p.referencia) = a.codigo
          OR (LENGTH(TRIM(p.referencia)) BETWEEN LENGTH(a.codigo) + 2 AND LENGTH(a.codigo) + 8
              AND RIGHT(TRIM(p.referencia), LENGTH(a.codigo)) = a.codigo
              AND LEFT(TRIM(p.referencia), LENGTH(TRIM(p.referencia)) - LENGTH(a.codigo)) ~ '^[A-Z]+$')
       WHERE p.origem = ${origem}
       ORDER BY p.codprod, a.ordem`;
  }

  /** Página da carga offline: por CODPROD, só os alterados depois de `desde`. */
  async paginaCarga(params: {
    depoisDe?: number;
    desde?: Date;
    limit: number;
  }): Promise<ProdutoEspelho[]> {
    const origem = this.origem();
    if (!origem) return [];
    return this.prisma.$queryRaw<ProdutoEspelho[]>`
      SELECT ${COLUNAS} FROM erp_produtos
       WHERE origem = ${origem}
         ${params.depoisDe ? Prisma.sql`AND codprod > ${params.depoisDe}` : Prisma.empty}
         ${params.desde ? Prisma.sql`AND atualizado_em > ${params.desde}` : Prisma.empty}
       ORDER BY codprod LIMIT ${params.limit}`;
  }

  /** Saldo do espelho, somado por produto e local, para a carga offline. */
  async paginaEstoque(params: {
    codemps: number[];
    locais: number[] | null;
    depoisDeProd?: number;
    depoisDeLocal?: number;
    limit: number;
  }): Promise<{ codprod: number; codlocal: number; estoque: number; reservado: number }[]> {
    const origem = this.origem();
    if (!origem || !params.codemps.length) return [];
    const prod = params.depoisDeProd ?? 0;
    const local = params.depoisDeLocal ?? 0;
    return this.prisma.$queryRaw`
      SELECT codprod, codlocal, SUM(estoque)::float8 AS estoque, SUM(reservado)::float8 AS reservado
        FROM erp_estoque
       WHERE origem = ${origem}
         AND codemp IN (${Prisma.join(params.codemps)})
         ${params.locais?.length ? Prisma.sql`AND codlocal IN (${Prisma.join(params.locais)})` : Prisma.empty}
         ${params.depoisDeProd ? Prisma.sql`AND (codprod > ${prod} OR (codprod = ${prod} AND codlocal > ${local}))` : Prisma.empty}
       GROUP BY codprod, codlocal
       ORDER BY codprod, codlocal
       LIMIT ${params.limit}`;
  }

  private grupo(f: FiltroBusca) {
    if (f.grupoEm) {
      return f.grupoEm.length
        ? Prisma.sql`AND codgrupoprod IN (${Prisma.join(f.grupoEm)})`
        : Prisma.sql`AND FALSE`;
    }
    return f.grupoDe && f.grupoAte
      ? Prisma.sql`AND codgrupoprod BETWEEN ${f.grupoDe} AND ${f.grupoAte}`
      : Prisma.empty;
  }
}

/** CODPROD igual ao termo (se for número) ou referência igual. */
export function condExata(termo: string): Prisma.Sql {
  const alvo = termo.trim().toUpperCase();
  const n = /^\d+$/.test(alvo) ? Number(alvo) : null;
  return n !== null && n <= MAX_INT
    ? Prisma.sql`(codprod = ${n} OR UPPER(TRIM(referencia)) = ${alvo})`
    : Prisma.sql`(UPPER(TRIM(referencia)) = ${alvo})`;
}

/** Todas as palavras batem; a que é marca (estrito) vira filtro na marca. */
export function condPalavras(palavras: string[], marcas: Set<string>): Prisma.Sql {
  if (!palavras.length) return Prisma.sql`FALSE`;
  return Prisma.join(
    palavras.map((w) => {
      if (marcas.has(w)) return Prisma.sql`marca_norm = ${w}`;
      const codigo = limparCodigo(w);
      return /\d/.test(codigo)
        ? Prisma.sql`(busca LIKE ${like(w)} OR codigos LIKE ${like(codigo)})`
        : Prisma.sql`busca LIKE ${like(w)}`;
    }),
    ' AND ',
  );
}

function todasNaDescricao(palavras: string[]): Prisma.Sql {
  return Prisma.join(
    palavras.map((w) => Prisma.sql`descr_norm LIKE ${like(normalizar(w))}`),
    ' AND ',
  );
}
