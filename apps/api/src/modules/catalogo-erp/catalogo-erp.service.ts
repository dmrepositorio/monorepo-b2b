import { Injectable, Logger } from '@nestjs/common';
import { GatewayClient } from '../erp-gateway/gateway.client';
import { notaModeloGateway } from '../erp-gateway/gateway-config.store';
import {
  ConsultaLR,
  LinhaLR,
  LoadRecordsService,
} from '../erp-gateway/load-records.service';

/**
 * Leituras do catálogo no ERP pela API Gateway (sem JSESSIONID).
 *
 * Só entidades e campos padrão: Produto, VolumeAlternativo, Estoque,
 * Empresa, Parceiro, GrupoProduto, TabelaPreco, Excecao e
 * ProdutoAlternativo pelo `loadRecords`; similares pelo REST
 * `/v1/produtos/{cod}/alternativos` e preço do carrinho pelo
 * `/v1/precos/contextualizado`.
 *
 * Preço, saldo e unidades ficam ao vivo. Só o que quase não muda (empresas,
 * tabela de preço vigente, nota modelo) fica em memória por poucos minutos.
 */

/** Unidade de venda de um produto (padrão com fator 1 e alternativas). */
export type UnidadeVendaRow = {
  codprod: number;
  codvol: string | null;
  descrvol: string | null;
  /** Unidades padrão em 1 desta. */
  fator: number;
  /** Ajuste de preço da embalagem (TGFVOA.MULTIPVLR); 1 na padrão. */
  multipvlr: number;
};

export type EstoqueLocalErp = {
  codemp: number;
  nomeempresa: string | null;
  codlocal: number;
  descrlocal: string | null;
  estoque: number;
  reservado: number;
  disponivel: number;
};

export type ProdutoDetalheErp = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  marca: string | null;
  codvol: string | null;
  agrupmin: number | null;
  impoe_agrup: string | null;
  ativo: boolean;
  revenda: boolean;
  compldesc: string | null;
  ncm: string | null;
  caracteristicas: string | null;
  codgrupoprod: number | null;
  descrgrupoprod: string | null;
  altura: number | null;
  largura: number | null;
  espessura: number | null;
  pesobruto: number | null;
  pesoliq: number | null;
};

/** Peso (kg) e medidas (mm) do cadastro do produto. */
export type MedidasProdutoErp = {
  codprod: number;
  codgrupoprod?: number | null;
  pesobruto: number | null;
  pesoliq?: number | null;
  altura: number | null;
  largura: number | null;
  espessura: number | null;
};

export type GrupoProdutoErp = {
  codgrupoprod: number;
  descrgrupoprod: string | null;
  codgrupai: number | null;
  grau: number | null;
  analitico: string | null;
};

export type TabelaPrecoErp = {
  codtab: number;
  nutab: number;
  dtvigor: string | null;
  percentual: number | null;
  codtaborig: number | null;
};

export type EstoqueErp = {
  codprod: number;
  codemp: number;
  codlocal: number;
  estoque: number;
  reservado: number;
};

/** O loadRecords aceita listas longas no IN, mas o Oracle corta em 1.000. */
const POR_LISTA = 500;
/** Empresas, tabela vigente e nota modelo: relidas a cada 10 minutos. */
const VALIDADE_MS = 10 * 60_000;
/** O REST de preço aceita até 50 produtos por consulta. */
const PRECOS_POR_CHAMADA = 50;

const num = (v: string | null | undefined): number => {
  const n = Number(v);
  return v != null && Number.isFinite(n) ? n : 0;
};
const numOuNulo = (v: string | null | undefined): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const texto = (v: string | null | undefined): string | null => v?.trim() || null;

/** Inteiros positivos, sem repetir: seguros para ir no texto de um IN. */
export function idsValidos(codigos: number[]): number[] {
  return [...new Set(codigos.map(Number))].filter((n) => Number.isInteger(n) && n >= 0);
}

function blocos<T>(lista: T[], tamanho: number): T[][] {
  const r: T[][] = [];
  for (let i = 0; i < lista.length; i += tamanho) r.push(lista.slice(i, i + tamanho));
  return r;
}

@Injectable()
export class CatalogoErpService {
  private readonly logger = new Logger(CatalogoErpService.name);
  private empresas: { valor: Map<number, number>; vence: number } | null = null;
  private readonly tabelas = new Map<number, { valor: TabelaPrecoErp | null; vence: number }>();
  private modelo: { nunota: number; codtipoper: number; codtipvenda: number | null; vence: number } | null =
    null;
  agora = () => Date.now();

  constructor(
    private readonly gw: GatewayClient,
    private readonly lr: LoadRecordsService,
  ) {}

  /** Todas as páginas de uma consulta (até `maxPaginas` de 50). */
  async todas(c: ConsultaLR, maxPaginas = 200): Promise<LinhaLR[]> {
    const linhas: LinhaLR[] = [];
    for (let p = 0; p < maxPaginas; p++) {
      const r = await this.lr.pagina(c, p);
      linhas.push(...r.linhas);
      if (!r.temMais) break;
    }
    return linhas;
  }

  /** `CODTAB` do cliente (campo padrão do Parceiro). Sem cliente, a tabela 0. */
  async codtabDoCliente(codparc?: number): Promise<number> {
    if (!codparc) return 0;
    const l = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: 'CODPARC,CODTAB',
      expressao: 'this.CODPARC = ?',
      parametros: [{ valor: codparc, tipo: 'I' }],
      ordem: 'this.CODPARC',
    });
    return num(l?.CODTAB);
  }

  /** Vendedor do cliente (TGFPAR.CODVEND); null sem vendedor. */
  async vendedorDoCliente(codparc: number): Promise<number | null> {
    const l = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: 'CODPARC,CODVEND',
      expressao: 'this.CODPARC = ?',
      parametros: [{ valor: codparc, tipo: 'I' }],
      ordem: 'this.CODPARC',
    });
    return num(l?.CODVEND) || null;
  }

  /**
   * Empresas com a mesma matriz (`TSIEMP.CODEMPMATRIZ`) da informada, como o
   * ERP soma o saldo. Empresa desconhecida conta sozinha.
   */
  async empresasDoGrupo(codemp: number): Promise<number[]> {
    if (!this.empresas || this.empresas.vence <= this.agora()) {
      const linhas = await this.todas({
        entidade: 'Empresa',
        campos: 'CODEMP,CODEMPMATRIZ',
        expressao: '1 = 1',
        ordem: 'this.CODEMP',
      });
      const valor = new Map(
        linhas.map((l) => [num(l.CODEMP), num(l.CODEMPMATRIZ) || num(l.CODEMP)]),
      );
      this.empresas = { valor, vence: this.agora() + VALIDADE_MS };
    }
    const mapa = this.empresas.valor;
    const matriz = mapa.get(codemp);
    if (matriz === undefined) return [codemp];
    return [...mapa.entries()].filter(([, m]) => m === matriz).map(([c]) => c);
  }

  /** Linhas da TGFEST dos produtos, nas empresas e locais pedidos. */
  async estoque(
    codprods: number[],
    codemps: number[],
    locais: number[] | null,
  ): Promise<EstoqueErp[]> {
    const ids = idsValidos(codprods);
    const emps = idsValidos(codemps);
    if (!ids.length || !emps.length) return [];
    const filtroLocal = locais?.length ? ` AND this.CODLOCAL IN (${idsValidos(locais).join(',')})` : '';
    const res: EstoqueErp[] = [];
    for (const bloco of blocos(ids, POR_LISTA)) {
      const linhas = await this.todas({
        entidade: 'Estoque',
        campos: 'CODPROD,CODEMP,CODLOCAL,ESTOQUE,RESERVADO',
        // Inteiros validados: listas no texto (IN não aceita parâmetro).
        expressao: `this.CODPROD IN (${bloco.join(',')}) AND this.CODEMP IN (${emps.join(',')})${filtroLocal}`,
        ordem: 'this.CODPROD, this.CODEMP, this.CODLOCAL',
      });
      for (const l of linhas) {
        res.push({
          codprod: num(l.CODPROD),
          codemp: num(l.CODEMP),
          codlocal: num(l.CODLOCAL),
          estoque: num(l.ESTOQUE),
          reservado: num(l.RESERVADO),
        });
      }
    }
    return res;
  }

  /** Saldo disponível (estoque − reservado) por produto, no grupo da empresa. */
  async disponivel(
    codprods: number[],
    codemp: number,
    locais: number[] | null,
  ): Promise<Map<number, number>> {
    const mapa = new Map<number, number>();
    if (!codprods.length) return mapa;
    const emps = await this.empresasDoGrupo(codemp);
    for (const e of await this.estoque(codprods, emps, locais)) {
      mapa.set(e.codprod, (mapa.get(e.codprod) ?? 0) + e.estoque - e.reservado);
    }
    return mapa;
  }

  /** Saldo por empresa e local, com os nomes; só os diferentes de zero. */
  async estoquePorLocal(
    codprod: number,
    codemp: number,
    locais: number[] | null,
  ): Promise<EstoqueLocalErp[]> {
    const emps = await this.empresasDoGrupo(codemp);
    const filtroLocal = locais?.length ? ` AND this.CODLOCAL IN (${idsValidos(locais).join(',')})` : '';
    const linhas = await this.todas(
      {
        entidade: 'Estoque',
        campos: 'CODPROD,CODEMP,CODLOCAL,ESTOQUE,RESERVADO',
        ligadas: { LocalFinanceiro: 'DESCRLOCAL', Empresa: 'NOMEFANTASIA' },
        expressao: `this.CODPROD = ? AND this.CODEMP IN (${idsValidos(emps).join(',')})${filtroLocal}`,
        parametros: [{ valor: codprod, tipo: 'I' }],
        ordem: 'this.CODEMP, this.CODLOCAL',
      },
      20,
    );
    const porChave = new Map<string, EstoqueLocalErp>();
    for (const l of linhas) {
      const chave = `${l.CODEMP}|${l.CODLOCAL}`;
      const atual =
        porChave.get(chave) ??
        ({
          codemp: num(l.CODEMP),
          nomeempresa: texto(l.Empresa_NOMEFANTASIA),
          codlocal: num(l.CODLOCAL),
          descrlocal: texto(l.LocalFinanceiro_DESCRLOCAL),
          estoque: 0,
          reservado: 0,
          disponivel: 0,
        } as EstoqueLocalErp);
      atual.estoque += num(l.ESTOQUE);
      atual.reservado += num(l.RESERVADO);
      atual.disponivel = atual.estoque - atual.reservado;
      porChave.set(chave, atual);
    }
    return [...porChave.values()]
      .filter((l) => l.disponivel !== 0)
      .sort((a, b) => b.disponivel - a.disponivel);
  }

  /**
   * Unidade padrão (fator 1) e alternativas vendáveis: ativas, genéricas
   * (sem controle), que multiplicam, com fator inteiro maior que 1 e
   * diferente da padrão.
   */
  async unidades(codprods: number[]): Promise<UnidadeVendaRow[]> {
    const ids = idsValidos(codprods);
    const res: UnidadeVendaRow[] = [];
    for (const bloco of blocos(ids, POR_LISTA)) {
      const lista = bloco.join(',');
      const padroes = await this.todas({
        entidade: 'Produto',
        campos: 'CODPROD,CODVOL',
        ligadas: { Volume: 'DESCRVOL' },
        expressao: `this.CODPROD IN (${lista})`,
        ordem: 'this.CODPROD',
      });
      const alternativas = await this.todas({
        entidade: 'VolumeAlternativo',
        campos: 'CODPROD,CODVOL,QUANTIDADE,MULTIPVLR,DIVIDEMULTIPLICA,CONTROLE',
        ligadas: { Volume: 'DESCRVOL' },
        expressao: `this.CODPROD IN (${lista}) AND this.ATIVO = 'S' AND this.QUANTIDADE > 1`,
        ordem: 'this.CODPROD',
      });
      const padraoDe = new Map(padroes.map((l) => [num(l.CODPROD), texto(l.CODVOL)]));
      for (const l of padroes) {
        const codvol = texto(l.CODVOL);
        if (!codvol) continue;
        res.push({
          codprod: num(l.CODPROD),
          codvol,
          descrvol: texto(l.Volume_DESCRVOL),
          fator: 1,
          multipvlr: 1,
        });
      }
      res.push(...alternativasVendaveis(alternativas, (c) => padraoDe.get(c) ?? null));
    }
    return res;
  }

  /**
   * Peso bruto (kg) e medidas (mm) do cadastro, para cotar frete. Produto
   * sem o campo preenchido vem com null.
   */
  async medidas(codprods: number[]): Promise<MedidasProdutoErp[]> {
    const ids = idsValidos(codprods);
    const res: MedidasProdutoErp[] = [];
    for (const bloco of blocos(ids, POR_LISTA)) {
      const linhas = await this.todas({
        entidade: 'Produto',
        campos: 'CODPROD,CODGRUPOPROD,PESOBRUTO,PESOLIQ,ALTURA,LARGURA,ESPESSURA',
        expressao: `this.CODPROD IN (${bloco.join(',')})`,
        ordem: 'this.CODPROD',
      });
      for (const l of linhas) {
        const positivo = (v: string | null | undefined) => {
          const n = numOuNulo(v);
          return n != null && n > 0 ? n : null;
        };
        res.push({
          codprod: num(l.CODPROD),
          codgrupoprod: positivo(l.CODGRUPOPROD),
          pesobruto: positivo(l.PESOBRUTO),
          pesoliq: positivo(l.PESOLIQ),
          altura: positivo(l.ALTURA),
          largura: positivo(l.LARGURA),
          espessura: positivo(l.ESPESSURA),
        });
      }
    }
    return res;
  }

  /** Descrição dos grupos de produto (GrupoProduto), por código. */
  async nomesDosGrupos(codigos: number[]): Promise<Map<number, string>> {
    const ids = idsValidos(codigos);
    const res = new Map<number, string>();
    for (const bloco of blocos(ids, POR_LISTA)) {
      const linhas = await this.todas({
        entidade: 'GrupoProduto',
        campos: 'CODGRUPOPROD,DESCRGRUPOPROD',
        expressao: `this.CODGRUPOPROD IN (${bloco.join(',')})`,
        ordem: 'this.CODGRUPOPROD',
      });
      for (const l of linhas) {
        const nome = texto(l.DESCRGRUPOPROD);
        if (nome) res.set(num(l.CODGRUPOPROD), nome);
      }
    }
    return res;
  }

  /**
   * Só as alternativas dos produtos de uma faixa de CODPROD (carga offline:
   * a padrão vem do próprio produto). `padrao` diz a unidade padrão de cada
   * produto, para descartar a alternativa igual a ela.
   */
  async alternativasPorFaixa(
    de: number,
    ate: number,
    padrao: (codprod: number) => string | null,
  ): Promise<UnidadeVendaRow[]> {
    const linhas = await this.todas(
      {
        entidade: 'VolumeAlternativo',
        campos: 'CODPROD,CODVOL,QUANTIDADE,MULTIPVLR,DIVIDEMULTIPLICA,CONTROLE',
        ligadas: { Volume: 'DESCRVOL' },
        expressao: `this.CODPROD BETWEEN ? AND ? AND this.ATIVO = 'S' AND this.QUANTIDADE > 1`,
        parametros: [
          { valor: de, tipo: 'I' },
          { valor: ate, tipo: 'I' },
        ],
        ordem: 'this.CODPROD',
      },
      400,
    );
    return alternativasVendaveis(linhas, padrao);
  }

  /** Um produto, com o cadastro que a tela de detalhe mostra. */
  async detalhe(codprod: number): Promise<ProdutoDetalheErp | null> {
    const l = await this.lr.primeiro({
      entidade: 'Produto',
      campos:
        'CODPROD,DESCRPROD,REFERENCIA,MARCA,CODVOL,AGRUPMIN,USAIMPAGRUPMIN,ATIVO,USOPROD,COMPLDESC,NCM,CARACTERISTICAS,CODGRUPOPROD,ALTURA,LARGURA,ESPESSURA,PESOBRUTO,PESOLIQ',
      ligadas: { GrupoProduto: 'DESCRGRUPOPROD' },
      expressao: 'this.CODPROD = ?',
      parametros: [{ valor: codprod, tipo: 'I' }],
      ordem: 'this.CODPROD',
    });
    if (!l) return null;
    return {
      codprod: num(l.CODPROD),
      descrprod: l.DESCRPROD ?? null,
      referencia: l.REFERENCIA ?? null,
      marca: l.MARCA ?? null,
      codvol: l.CODVOL ?? null,
      agrupmin: numOuNulo(l.AGRUPMIN),
      impoe_agrup: l.USAIMPAGRUPMIN ?? null,
      ativo: l.ATIVO === 'S',
      revenda: l.USOPROD === 'R',
      compldesc: l.COMPLDESC ?? null,
      ncm: l.NCM ?? null,
      caracteristicas: l.CARACTERISTICAS ?? null,
      codgrupoprod: numOuNulo(l.CODGRUPOPROD),
      descrgrupoprod: l.GrupoProduto_DESCRGRUPOPROD ?? null,
      altura: numOuNulo(l.ALTURA),
      largura: numOuNulo(l.LARGURA),
      espessura: numOuNulo(l.ESPESSURA),
      pesobruto: numOuNulo(l.PESOBRUTO),
      pesoliq: numOuNulo(l.PESOLIQ),
    };
  }

  /** Similares do produto (TGFPAL) pelo REST, a lista do painel do ERP. */
  async alternativos(codprod: number): Promise<number[]> {
    const codigos: number[] = [];
    for await (const pagina of this.gw.paginar<{ codigoProduto?: number }>(
      `/v1/produtos/${Math.trunc(codprod)}/alternativos`,
      'produtos',
      {},
      20,
    )) {
      for (const p of pagina) {
        const n = Number(p.codigoProduto);
        if (Number.isInteger(n) && n > 0) codigos.push(n);
      }
    }
    return [...new Set(codigos)];
  }

  /**
   * Códigos semelhantes (TGFPAL): os alternativos do produto, quem o tem como
   * alternativo e os alternativos dos alternativos, numa consulta só.
   */
  async codigosSimilares(codprod: number): Promise<number[]> {
    const linhas = await this.todas(
      {
        entidade: 'ProdutoAlternativo',
        campos: 'CODPROD,CODPRODALT',
        expressao:
          'this.CODPROD = ? OR this.CODPRODALT = ? OR this.CODPROD IN (SELECT a.CODPRODALT FROM TGFPAL a WHERE a.CODPROD = ?)',
        parametros: [
          { valor: codprod, tipo: 'I' },
          { valor: codprod, tipo: 'I' },
          { valor: codprod, tipo: 'I' },
        ],
        ordem: 'this.CODPROD, this.CODPRODALT',
      },
      20,
    );
    return codigosDosSimilares(codprod, linhas);
  }

  /**
   * Alternativos (1º e 2º nível) de uma lista de produtos, para a busca por
   * código trazer os similares como o ERP. Limitado a `maxPaginas` de 50
   * ligações: cada página custa ~1,5 s no sandbox.
   */
  async similaresDe(codprods: number[], maxPaginas = 2): Promise<number[]> {
    const ids = idsValidos(codprods).slice(0, POR_LISTA);
    if (!ids.length) return [];
    const lista = ids.join(',');
    const linhas = await this.todas(
      {
        entidade: 'ProdutoAlternativo',
        campos: 'CODPROD,CODPRODALT',
        expressao: `this.CODPROD IN (${lista}) OR this.CODPROD IN (SELECT a.CODPRODALT FROM TGFPAL a WHERE a.CODPROD IN (${lista}))`,
        ordem: 'this.CODPROD, this.CODPRODALT',
      },
      maxPaginas,
    );
    const origem = new Set(ids);
    const primeiro = new Set<number>();
    for (const l of linhas) if (origem.has(num(l.CODPROD))) primeiro.add(num(l.CODPRODALT));
    const todos = new Set(primeiro);
    for (const l of linhas) if (primeiro.has(num(l.CODPROD))) todos.add(num(l.CODPRODALT));
    return [...todos].slice(0, 1000);
  }

  /**
   * Grupos de produto ativos. `somenteCatalogo` deixa só os que pendem de
   * uma raiz `LINHA %` e têm produto ativo de revenda (ver ProductGroupService).
   */
  async grupos(params: {
    grau?: number;
    codgrupai?: number;
    somenteCatalogo?: boolean;
  }): Promise<GrupoProdutoErp[]> {
    const e = [`NVL(this.ATIVO, 'S') = 'S'`];
    const p: ConsultaLR['parametros'] = [];
    if (params.grau !== undefined) {
      e.push('this.GRAU = ?');
      p.push({ valor: params.grau, tipo: 'I' });
    }
    if (params.codgrupai !== undefined) {
      e.push('this.CODGRUPAI = ?');
      p.push({ valor: params.codgrupai, tipo: 'I' });
    }
    if (params.somenteCatalogo !== false) {
      e.push(
        `EXISTS (SELECT 1 FROM TGFGRU raiz WHERE raiz.GRAU = 1 AND raiz.DESCRGRUPOPROD LIKE 'LINHA %' AND this.CODGRUPOPROD BETWEEN raiz.CODGRUPOPROD AND raiz.CODGRUPOPROD + 10000000 - 1)`,
        `EXISTS (SELECT 1 FROM TGFPRO pr WHERE pr.ATIVO = 'S' AND pr.USOPROD = 'R' AND pr.CODGRUPOPROD BETWEEN this.CODGRUPOPROD AND this.CODGRUPOPROD + 100000 - 1)`,
      );
    }
    const linhas = await this.todas(
      {
        entidade: 'GrupoProduto',
        campos: 'CODGRUPOPROD,DESCRGRUPOPROD,CODGRUPAI,GRAU,ANALITICO',
        expressao: e.join(' AND '),
        parametros: p,
        ordem: 'this.DESCRGRUPOPROD, this.CODGRUPOPROD',
      },
      400,
    );
    return linhas.map(paraGrupo);
  }

  /** Árvore inteira de grupos ativos (para a subárvore dos grupos liberados). */
  async arvoreGrupos(): Promise<GrupoProdutoErp[]> {
    const linhas = await this.todas(
      {
        entidade: 'GrupoProduto',
        campos: 'CODGRUPOPROD,DESCRGRUPOPROD,CODGRUPAI,GRAU,ANALITICO',
        expressao: `NVL(this.ATIVO, 'S') = 'S'`,
        ordem: 'this.CODGRUPOPROD',
      },
      400,
    );
    return linhas.map(paraGrupo);
  }

  async grupo(codgrupoprod: number): Promise<GrupoProdutoErp | null> {
    const l = await this.lr.primeiro({
      entidade: 'GrupoProduto',
      campos: 'CODGRUPOPROD,DESCRGRUPOPROD,CODGRUPAI,GRAU,ANALITICO',
      expressao: 'this.CODGRUPOPROD = ?',
      parametros: [{ valor: codgrupoprod, tipo: 'I' }],
      ordem: 'this.CODGRUPOPROD',
    });
    return l ? paraGrupo(l) : null;
  }

  /** Vigência atual da tabela de preço (a de DTVIGOR mais recente até hoje). */
  async tabelaVigente(codtab: number): Promise<TabelaPrecoErp | null> {
    const guardada = this.tabelas.get(codtab);
    if (guardada && guardada.vence > this.agora()) return guardada.valor;
    const l = await this.lr.primeiro({
      entidade: 'TabelaPreco',
      campos: 'NUTAB,CODTAB,DTVIGOR,PERCENTUAL,CODTABORIG',
      expressao: 'this.CODTAB = ? AND this.DTVIGOR <= SYSDATE',
      parametros: [{ valor: codtab, tipo: 'I' }],
      ordem: 'this.DTVIGOR DESC, this.NUTAB DESC',
    });
    const valor = l ? paraTabela(l) : null;
    if (this.tabelas.size > 500) this.tabelas.clear();
    this.tabelas.set(codtab, { valor, vence: this.agora() + VALIDADE_MS });
    return valor;
  }

  /** Vigência atual de cada tabela usada por algum cliente ativo. */
  async tabelasVigentes(): Promise<TabelaPrecoErp[]> {
    const linhas = await this.todas({
      entidade: 'TabelaPreco',
      campos: 'NUTAB,CODTAB,DTVIGOR,PERCENTUAL,CODTABORIG',
      expressao:
        "this.DTVIGOR = (SELECT MAX(t2.DTVIGOR) FROM TGFTAB t2 WHERE t2.CODTAB = this.CODTAB AND t2.DTVIGOR <= SYSDATE) AND EXISTS (SELECT 1 FROM TGFPAR p WHERE NVL(p.CODTAB, 0) = this.CODTAB AND p.ATIVO = 'S' AND p.CLIENTE = 'S')",
      ordem: 'this.CODTAB, this.NUTAB',
    });
    // Duas vigências no mesmo dia: fica a de maior NUTAB.
    const porTab = new Map<number, TabelaPrecoErp>();
    for (const t of linhas.map(paraTabela)) porTab.set(t.codtab, t);
    return [...porTab.values()];
  }

  /**
   * Preço de cada produto na tabela `codtab` (TGFEXC): o da vigência mais
   * recente, até hoje, que tem o produto. É o mesmo valor que o
   * `/v1/precos/contextualizado` devolveu no sandbox (876 → 100,31; 413 →
   * 5,7931; 563 → 10,2216). Produto sem preço fica fora do mapa.
   */
  async precosDaTabela(codtab: number, codprods: number[]): Promise<Map<number, number>> {
    const mapa = new Map<number, number>();
    for (const bloco of blocos(idsValidos(codprods), POR_LISTA)) {
      const linhas = await this.todas({
        entidade: 'Excecao',
        campos: 'NUTAB,CODPROD,VLRVENDA',
        expressao: `this.CODPROD IN (${bloco.join(',')}) AND NVL(this.CODLOCAL, 0) = 0 AND this.NUTAB = (SELECT MAX(t.NUTAB) KEEP (DENSE_RANK LAST ORDER BY t.DTVIGOR) FROM TGFTAB t JOIN TGFEXC x ON x.NUTAB = t.NUTAB AND x.CODPROD = this.CODPROD AND NVL(x.CODLOCAL, 0) = 0 WHERE t.CODTAB = ? AND t.DTVIGOR <= SYSDATE)`,
        parametros: [{ valor: codtab, tipo: 'I' }],
        ordem: 'this.CODPROD',
      });
      for (const l of linhas) {
        const v = num(l.VLRVENDA);
        if (v > 0 && !mapa.has(num(l.CODPROD))) mapa.set(num(l.CODPROD), v);
      }
    }
    return mapa;
  }

  /**
   * Preço do cliente pela tabela dele: o preço próprio da tabela (TGFEXC) e,
   * sem ele, o da tabela 0 com o percentual da vigência
   * (`preço = base × (1 + PERCENTUAL/100)`, a mesma conta da carga offline).
   * Tabela sem percentual e sem preço próprio deixa o produto sem preço.
   */
  async precosDoCliente(codtab: number, codprods: number[]): Promise<Map<number, number>> {
    const ids = idsValidos(codprods);
    if (!ids.length) return new Map();
    const base = await this.precosDaTabela(0, ids);
    if (codtab === 0) return base;

    const tabela = await this.tabelaVigente(codtab);
    const proprios = await this.precosDaTabela(codtab, ids);
    const mapa = new Map(proprios);
    const pct = tabela?.percentual ?? null;
    if (pct !== null) {
      for (const c of ids) {
        const b = base.get(c);
        if (!mapa.has(c) && b !== undefined) {
          mapa.set(c, Math.round(b * (1 + pct / 100) * 10_000) / 10_000);
        }
      }
    }
    return mapa;
  }

  /** TOP e tipo de negociação da nota modelo (cartão do Gateway no painel). */
  async notaModelo(): Promise<{ nunota: number; codtipoper: number; codtipvenda: number | null } | null> {
    const nunota = notaModeloGateway();
    if (!nunota) return null;
    if (this.modelo?.nunota === nunota && this.modelo.vence > this.agora()) return this.modelo;
    const l = await this.lr.primeiro({
      entidade: 'CabecalhoNota',
      campos: 'NUNOTA,CODTIPOPER,CODTIPVENDA',
      expressao: 'this.NUNOTA = ?',
      parametros: [{ valor: nunota, tipo: 'I' }],
      ordem: 'this.NUNOTA',
    });
    if (!l) return null;
    this.modelo = {
      nunota,
      codtipoper: num(l.CODTIPOPER),
      codtipvenda: num(l.CODTIPVENDA) || null,
      vence: this.agora() + VALIDADE_MS,
    };
    return this.modelo;
  }

  /**
   * Preço que o ERP cobraria do cliente, com negociação e promoção
   * (`/v1/precos/contextualizado`), na unidade padrão e quantidade 1. Lento
   * (2,4 s para 1 item, 6,9 s para 3 no sandbox): só para poucos produtos.
   */
  async precosContextualizados(
    ctx: { codemp: number; codparc: number; codvend: number },
    itens: { codprod: number; codvol: string }[],
  ): Promise<Map<number, number>> {
    const mapa = new Map<number, number>();
    const modelo = await this.notaModelo();
    if (!modelo || !modelo.codtipvenda || !itens.length) return mapa;
    for (const lote of blocos(itens, PRECOS_POR_CHAMADA)) {
      const r = await this.gw.post<{
        produtos?: { codigoProduto: number; valor: number }[];
      }>('/v1/precos/contextualizado', {
        codigoEmpresa: ctx.codemp,
        codigoCliente: ctx.codparc,
        codigoVendedor: ctx.codvend,
        codigoTipoOperacao: modelo.codtipoper,
        codigoTipoNegociacao: modelo.codtipvenda,
        data: dataBr(new Date(this.agora())),
        produtos: lote.map((i) => ({
          codigoProduto: i.codprod,
          codigoLocalEstoque: 0,
          controle: ' ',
          unidade: i.codvol,
          quantidade: 1,
        })),
      });
      for (const p of r?.produtos ?? []) {
        const v = Number(p.valor);
        if (v > 0 && !mapa.has(Number(p.codigoProduto))) mapa.set(Number(p.codigoProduto), v);
      }
    }
    return mapa;
  }
}

function paraGrupo(l: LinhaLR): GrupoProdutoErp {
  return {
    codgrupoprod: num(l.CODGRUPOPROD),
    descrgrupoprod: l.DESCRGRUPOPROD ?? null,
    codgrupai: numOuNulo(l.CODGRUPAI),
    grau: numOuNulo(l.GRAU),
    analitico: l.ANALITICO ?? null,
  };
}

function paraTabela(l: LinhaLR): TabelaPrecoErp {
  return {
    codtab: num(l.CODTAB),
    nutab: num(l.NUTAB),
    dtvigor: l.DTVIGOR ?? null,
    percentual: numOuNulo(l.PERCENTUAL),
    codtaborig: numOuNulo(l.CODTABORIG),
  };
}

/** Regras da TGFVOA para vender sem dízima (as mesmas da consulta antiga). */
export function alternativasVendaveis(
  linhas: LinhaLR[],
  padrao: (codprod: number) => string | null,
): UnidadeVendaRow[] {
  const res: UnidadeVendaRow[] = [];
  for (const l of linhas) {
    const codprod = num(l.CODPROD);
    const codvol = texto(l.CODVOL);
    const fator = num(l.QUANTIDADE);
    if (
      !codvol ||
      codvol === padrao(codprod) ||
      (l.DIVIDEMULTIPLICA ?? 'M') !== 'M' ||
      (l.CONTROLE ?? '').trim() !== '' ||
      !Number.isInteger(fator) ||
      fator <= 1
    ) {
      continue;
    }
    res.push({
      codprod,
      codvol,
      descrvol: texto(l.Volume_DESCRVOL),
      fator,
      multipvlr: num(l.MULTIPVLR) > 0 ? num(l.MULTIPVLR) : 1,
    });
  }
  return res;
}

/** 1º nível nos dois sentidos e 2º nível a partir do produto, sem ele mesmo. */
export function codigosDosSimilares(codprod: number, linhas: LinhaLR[]): number[] {
  const pares = linhas.map((l) => [num(l.CODPROD), num(l.CODPRODALT)] as const);
  const primeiro = new Set(pares.filter(([p]) => p === codprod).map(([, a]) => a));
  const codigos = new Set<number>(primeiro);
  for (const [p, a] of pares) {
    if (a === codprod) codigos.add(p);
    if (primeiro.has(p)) codigos.add(a);
  }
  codigos.delete(codprod);
  return [...codigos].filter((n) => Number.isFinite(n) && n > 0);
}

/** dd/mm/aaaa no fuso de Brasília. */
export function dataBr(d: Date): string {
  const [a, m, dia] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })
    .format(d)
    .split('-');
  return `${dia}/${m}/${a}`;
}
