import { Injectable } from '@nestjs/common';
import { BuscaProdutosService, ProdutoEspelho } from '../catalogo-erp/busca-produtos.service';
import { CatalogoConfigService } from '../catalogo-erp/catalogo-config.service';
import { CatalogoErpService } from '../catalogo-erp/catalogo-erp.service';
import { unidadesPorProduto } from '../product/unidades';
import { FreteService } from '../carrier/frete.service';

const FUSO_ERP = process.env.GATEWAY_FUSO || 'America/Sao_Paulo';

/**
 * `YYYY-MM-DD HH:MM:SS` na hora de Brasília (o formato que o app manda) para
 * o instante certo.
 */
export function instanteDe(desde: string, fuso = FUSO_ERP): Date {
  const [d, h] = desde.split(' ');
  const comoUtc = new Date(`${d}T${h}Z`);
  // Diferença do fuso naquele instante (Brasília não tem mais horário de verão,
  // mas o cálculo não depende disso).
  const local = new Date(comoUtc.toLocaleString('en-US', { timeZone: fuso }));
  const utc = new Date(comoUtc.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(comoUtc.getTime() + (utc.getTime() - local.getTime()));
}

/**
 * Carga do catálogo para o app trabalhar offline. O app chama em laço até
 * `proximo` vir nulo.
 *
 * Tudo pela API Gateway: produtos e saldo saem do espelho no Postgres
 * (`erp_produtos` e `erp_estoque`, ver EspelhoProdutosService), porque pelo
 * loadRecords (50 linhas por chamada) a carga não caberia numa requisição.
 * As unidades alternativas da página vêm ao vivo do ERP, e as tabelas de
 * preço também (são poucas dezenas).
 *
 * O preço vai como **base + percentual**: o app guarda o preço da tabela 0
 * por produto e o percentual de cada tabela, e multiplica.
 */
@Injectable()
export class SyncService {
  constructor(
    private readonly busca: BuscaProdutosService,
    private readonly erp: CatalogoErpService,
    private readonly config: CatalogoConfigService,
    private readonly fretes: FreteService,
  ) {}

  async produtos(params: { depoisDe?: number; desde?: string; limit?: number }) {
    const limit = Math.min(params.limit ?? 5000, 5000);

    const itens = await this.busca.paginaCarga({
      depoisDe: params.depoisDe,
      // `desde` compara com a hora em que o espelho viu a mudança.
      desde: params.desde ? instanteDe(params.desde) : undefined,
      limit,
    });

    const formatados = itens.map((p) => this.formatProduto(p));

    // Unidades alternativas da página numa leitura só, pela faixa de CODPROD
    // (a página vem ordenada por ele). O preço e o saldo de cada unidade o
    // app calcula: preço = base × percentual × fator × multiplicador.
    const codprods = formatados.map((p) => p.codprod);
    const agrupamento = new Map(formatados.map((p) => [p.codprod, p.agrupamento_minimo]));
    const padrao = new Map(formatados.map((p) => [p.codprod, p.unidade]));
    const unidades = codprods.length
      ? unidadesPorProduto(
          [
            // A padrão de cada produto, que a leitura por faixa não traz.
            ...formatados.map((p) => ({
              codprod: p.codprod,
              codvol: p.unidade,
              descrvol: null,
              fator: 1,
              multipvlr: 1,
            })),
            ...(await this.erp.alternativasPorFaixa(
              Math.min(...codprods),
              Math.max(...codprods),
              (c) => padrao.get(c) ?? null,
            )),
          ],
          (c) => agrupamento.get(c) ?? null,
        )
      : new Map();

    return {
      itens: formatados.map((p) => ({
        ...p,
        unidades: unidades.get(p.codprod) ?? [],
      })),
      proximo: itens.length === limit ? Number(itens[itens.length - 1].codprod) : null,
    };
  }

  async estoque(params: {
    codemp: number;
    depoisDeProd?: number;
    depoisDeLocal?: number;
    limit?: number;
  }) {
    const limit = Math.min(params.limit ?? 5000, 5000);
    const [codemps, locais] = await Promise.all([
      this.erp.empresasDoGrupo(params.codemp),
      this.config.locaisVenda(),
    ]);

    const itens = await this.busca.paginaEstoque({
      codemps,
      locais,
      depoisDeProd: params.depoisDeProd,
      depoisDeLocal: params.depoisDeLocal,
      limit,
    });

    const ultimo = itens.length === limit ? itens[itens.length - 1] : null;

    return {
      itens: itens.map((e) => ({
        codprod: Number(e.codprod),
        codlocal: Number(e.codlocal),
        estoque: Number(e.estoque ?? 0),
        reservado: Number(e.reservado ?? 0),
      })),
      // Cursor composto: paginar só por produto perderia locais.
      proximo: ultimo
        ? { codprod: Number(ultimo.codprod), codlocal: Number(ultimo.codlocal) }
        : null,
    };
  }

  /** Percentual da vigência atual de cada tabela usada por cliente ativo. */
  async tabelas() {
    const itens = await this.erp.tabelasVigentes();

    return {
      itens: itens.map((t) => ({
        codtab: Number(t.codtab),
        // Nulo = tabela não derivável por percentual: o app pergunta online.
        percentual: t.percentual === null ? null : Number(t.percentual),
      })),
    };
  }

  /**
   * Faixas de frete por cidade para o app calcular offline. Vinham das
   * tabelas AD_TABFRT/AD_TABFRTCID da Social; agora saem das rotas das
   * "Tabelas para cálculo de frete" do Sankhya (as mesmas de
   * /carriers/opcoes). Ver FreteService.faixasOffline.
   */
  async frete() {
    return this.fretes.faixasOffline();
  }

  private formatProduto(p: ProdutoEspelho) {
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
      agrupamento_minimo: p.impoe_agrup === 'S' && agrupamento > 1 ? agrupamento : null,
      codigos: p.codigos?.trim() || null,
    };
  }
}
