import { Injectable } from '@nestjs/common';
import {
  EstoqueCarga,
  ProdutoCarga,
  SankhyaRepository,
} from '../sankhya/sankhya.repository';
import { unidadesPorProduto } from '../product/unidades';

/**
 * Carga do catálogo para o app trabalhar offline.
 *
 * Paginado porque o `DbExplorerSP.executeQuery` corta em **5.000 linhas por
 * chamada** — medido: pedindo 10.000 e 50.000 vieram 5.000 nas duas. O app
 * chama em laço até `proximo` vir nulo.
 *
 * Sem espelho no servidor de propósito. Cheguei a propor um, e a medição
 * derrubou: a carga inteira custa ~80s (35 páginas de produto a ~2s, 43 de
 * estoque a ~186ms), uma vez por vendedor por dia. Guardar uma cópia no
 * Postgres só para repassar seria peça a mais sem problema que resolvesse.
 *
 * O preço vai como **base + percentual**: `SNK_PRECO(23,X)/SNK_PRECO(0,X)` deu
 * 0,97 constante e a tabela 23 tem `PERCENTUAL = -3`. Então o app guarda um
 * preço por produto e uma tabelinha de percentuais, e multiplica — em vez de
 * preço x produto x tabela.
 */
@Injectable()
export class SyncService {
  constructor(private readonly repo: SankhyaRepository) {}

  async produtos(params: {
    depoisDe?: number;
    desde?: string;
    limit?: number;
  }) {
    const limit = Math.min(params.limit ?? 5000, 5000);

    const itens = await this.repo.syncProdutos({
      depoisDe: params.depoisDe,
      desde: params.desde,
      limit,
    });

    const formatados = itens.map((p) => this.formatProduto(p));

    // Unidades da página numa consulta só, pela faixa de CODPROD (a página
    // vem ordenada por ele). O preço e o saldo de cada unidade o app calcula:
    // preço = base × percentual × fator × multiplicador.
    const codprods = formatados.map((p) => p.codprod);
    const agrupamento = new Map(
      formatados.map((p) => [p.codprod, p.agrupamento_minimo]),
    );
    const unidades = codprods.length
      ? unidadesPorProduto(
          [
            // A padrão de cada produto, que a consulta por faixa não traz.
            ...formatados.map((p) => ({
              codprod: p.codprod,
              codvol: p.unidade,
              descrvol: null,
              fator: 1,
              multipvlr: 1,
            })),
            ...(await this.repo.findUnidadesVenda({
              de: Math.min(...codprods),
              ate: Math.max(...codprods),
            })),
          ],
          (c) => agrupamento.get(c) ?? null,
        )
      : new Map();

    return {
      itens: formatados.map((p) => ({
        ...p,
        unidades: unidades.get(p.codprod) ?? [],
      })),
      proximo: this.cursor(itens, limit, (p) => Number(p.codprod)),
    };
  }

  async estoque(params: {
    codemp: number;
    depoisDeProd?: number;
    depoisDeLocal?: number;
    limit?: number;
  }) {
    const limit = Math.min(params.limit ?? 5000, 5000);

    const itens = await this.repo.syncEstoque({ ...params, limit });

    const ultimo = itens.length === limit ? itens[itens.length - 1] : null;

    return {
      itens: itens.map((e) => this.formatEstoque(e)),
      // Cursor composto: a PK é (CODPROD, CODLOCAL), e paginar só por produto
      // perderia locais de um produto que tem vários.
      proximo: ultimo
        ? { codprod: Number(ultimo.codprod), codlocal: Number(ultimo.codlocal) }
        : null,
    };
  }

  /**
   * Percentual por tabela de preço. Cabe numa resposta só — são poucas dezenas
   * de tabelas em uso, não as 2.268 cadastradas.
   */
  async tabelas() {
    const itens = await this.repo.syncTabelasPreco();

    return {
      itens: itens.map((t) => ({
        codtab: Number(t.codtab),
        // Nulo = tabela não derivável por percentual. O app não consegue
        // calcular o preço desses clientes offline e precisa perguntar online.
        percentual: t.percentual === null ? null : Number(t.percentual),
      })),
    };
  }

  /**
   * Tabela de frete da frota própria: faixa de valor da nota por cidade.
   *
   * Vai inteira, sem paginar — medido: 11 faixas em 5 cidades. `vlrminnf` é o
   * mínimo da nota para a tabela valer, e repete em todas as linhas porque
   * mora no cabeçalho (`AD_TABFRT`).
   */
  async frete() {
    const itens = await this.repo.syncFrete();

    return {
      minimo_nota: itens.length ? Number(itens[0].vlrminnf ?? 0) : 0,
      itens: itens.map((f) => ({
        codcid: Number(f.codcid),
        valor_de: Number(f.vlrini ?? 0),
        valor_ate: Number(f.vlrfin ?? 0),
        frete: Number(f.vlrfrete ?? 0),
      })),
    };
  }

  /** Página cheia significa que provavelmente há mais; página curta é o fim. */
  private cursor<T>(itens: T[], limit: number, chave: (i: T) => number) {
    return itens.length === limit ? chave(itens[itens.length - 1]) : null;
  }

  private formatProduto(p: ProdutoCarga) {
    const agrupamento = Number(p.agrupmin ?? 1);

    return {
      codprod: Number(p.codprod),
      descrprod: p.descrprod?.trim() ?? null,
      referencia: p.referencia?.trim() || null,
      marca: p.marca?.trim() || null,
      unidade: p.codvol?.trim() || null,
      // Preço da tabela base (CODTAB 0). O do cliente sai daqui vezes o
      // percentual da tabela dele.
      preco_base: Number(p.preco_base ?? 0) || null,
      agrupamento_minimo:
        p.impoe_agrup === 'S' && agrupamento > 1 ? agrupamento : null,
      codigos: p.codigos?.trim() || null,
    };
  }

  private formatEstoque(e: EstoqueCarga) {
    return {
      codprod: Number(e.codprod),
      codlocal: Number(e.codlocal),
      estoque: Number(e.estoque ?? 0),
      reservado: Number(e.reservado ?? 0),
    };
  }
}
