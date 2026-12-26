import { BadRequestException, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { configGateway } from '../erp-gateway/gateway-config.store';
import { LinhaLR, LoadRecordsService } from '../erp-gateway/load-records.service';
import { origemGateway } from '../erp-gateway/vendedores-gateway.service';
import { CatalogoErpService, idsValidos } from './catalogo-erp.service';
import { descendentes, GruposLiberadosService } from './grupos-liberados.service';
import {
  ativoRevenda,
  dataHoraErp,
  ESPELHO_PRODUTOS,
  linhaEspelho,
  semMilissegundos,
  StatusEspelho,
  VAZIO,
} from './linha-espelho';
import { lerChave, lerJson, salvarChave } from './espelho-produtos.settings';

/** Carga completa dos produtos ao menos uma vez por dia. */
const VALIDADE_COMPLETA_MS = 24 * 60 * 60_000;
/** Folga no marco: relógio do ERP e gravações em andamento. */
const FOLGA_MARCO_MS = 10 * 60_000;
/** Grava o cursor da carga completa a cada tantas páginas. */
const PAGINAS_POR_PONTO = 10;

const CAMPOS_PRODUTO =
  'CODPROD,DESCRPROD,REFERENCIA,REFFORN,MARCA,CODVOL,AGRUPMIN,USAIMPAGRUPMIN,ATIVO,USOPROD,CODGRUPOPROD,DTALTER,' +
  'PESOBRUTO,PESOLIQ,ALTURA,LARGURA,ESPESSURA';

const ATIVO_REVENDA_SQL = "this.ATIVO = 'S' AND this.USOPROD = 'R'";

/** Escopo de uma carga avulsa: um produto, um grupo (subárvore) ou uma marca. */
export type EscopoCarga =
  | { codprod: number }
  | { codgrupoprod: number }
  | { marca: string };

/** Como ler e limpar um escopo: a condição no ERP e a remoção restrita no espelho. */
type PlanoEscopo = {
  condicao: string;
  parametros: { valor: string | number; tipo: 'S' | 'I' }[];
  limpar: (origem: string, inicio: Date) => Promise<number>;
};

/**
 * Motor da carga dos produtos no espelho (`erp_produtos`), alimentado pela API
 * Gateway (loadRecords).
 *
 * - **Carga completa** (primeira vez, uma vez por dia, botão do painel ou troca
 *   de Gateway): percorre o Produto por CODPROD, 50 por vez, com os códigos de
 *   barras (CodigoBarras), os códigos no fornecedor (RelacionamentoParceiroProduto)
 *   e o preço da tabela 0 (Excecao). Retoma do cursor depois de reiniciar. No
 *   fim apaga o que não veio.
 * - **Alterações** (a cada GATEWAY_PRODUTOS_SYNC_MIN, padrão 15): os alterados
 *   (DTALTER) ou com preço alterado (TGFEXC.DHALTREG) desde a última rodada.
 *   Quem deixou de ser ativo de revenda sai.
 *
 * Código de barras ou do fornecedor novo, sem alteração no produto, só entra na
 * carga completa seguinte. Uma carga por vez (mutex): o status é único.
 */
export class CargaProdutosService {
  private readonly logger = new Logger(CargaProdutosService.name);
  private execucao: Promise<StatusEspelho> | null = null;
  private status: StatusEspelho = { ...VAZIO };

  /** Grupos permitidos nesta execução; null = sem lista de grupos liberados. */
  private permitidos: Set<number> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly lr: LoadRecordsService,
    private readonly erp: CatalogoErpService,
    private readonly grupos?: GruposLiberadosService,
  ) {}

  /** Status da rodada em memória (vazio se nenhuma rodou desde o início). */
  get statusAtual(): StatusEspelho {
    return this.status;
  }

  /** Ativo de revenda e, havendo lista, de um grupo liberado. */
  private entra = (l: LinhaLR) =>
    ativoRevenda(l) && (!this.permitidos || this.permitidos.has(Number(l.CODGRUPOPROD)));

  /**
   * A lista de grupos mudou: tira já quem saiu e roda a carga completa em
   * segundo plano para trazer quem entrou.
   */
  async aplicarGruposLiberados() {
    this.grupos?.limpar();
    const permitidos = (await this.grupos?.permitidos()) ?? null;
    let removidos = 0;
    if (permitidos) {
      removidos = await this.prisma.$executeRaw`
        DELETE FROM erp_produtos
         WHERE codgrupoprod IS NULL OR NOT (codgrupoprod = ANY(${[...permitidos]}::int[]))`;
    }
    // Uma carga já rodando usa a lista antiga: a nova completa vem depois dela.
    if (configGateway()) {
      const antes = this.execucao ?? Promise.resolve(null);
      void antes
        .catch(() => null)
        .then(() => this.sincronizar(true))
        .catch(() => undefined);
    }
    return { removidos: Number(removidos) };
  }

  sincronizar(forcarCompleta = false): Promise<StatusEspelho> {
    if (!this.execucao) {
      this.execucao = this.rodar(forcarCompleta).finally(() => {
        this.execucao = null;
      });
    }
    return this.execucao;
  }

  /** Carga avulsa de um escopo (produto, grupo ou marca). Divide o mutex com a carga completa. */
  sincronizarEscopo(escopo: EscopoCarga): Promise<StatusEspelho> {
    if (!this.execucao) {
      this.execucao = this.rodarEscopo(escopo).finally(() => {
        this.execucao = null;
      });
    }
    return this.execucao;
  }

  /**
   * Relê só o escopo e grava (upsert). Remove apenas dentro do escopo o que não
   * veio nesta rodada (sincronizado_em < inicio): nunca a limpeza global, então
   * os produtos de fora do escopo ficam intactos. Não mexe nos marcos da carga
   * completa/alterações.
   */
  private async rodarEscopo(escopo: EscopoCarga): Promise<StatusEspelho> {
    const s: StatusEspelho = {
      ...VAZIO,
      tipo: 'escopo',
      rodando: true,
      iniciado_em: new Date().toISOString(),
    };
    this.status = s;
    // TIMESTAMP(0): ver a carga completa de produtos.
    const inicio = semMilissegundos(new Date());
    try {
      const origem = origemGateway();
      if (!origem) throw new Error('API Gateway do Sankhya não configurada.');
      this.permitidos = (await this.grupos?.permitidos()) ?? null;
      const plano = await this.planoDoEscopo(escopo);
      await this.porCursor(plano.condicao, plano.parametros, (linhas) =>
        this.gravarPagina(origem, linhas, s),
      );
      s.removidos += await plano.limpar(origem, inicio);
      this.logger.log(
        `Espelho de produtos (escopo): ${s.lidos} lidos, ${s.gravados} gravados, ${s.removidos} removidos`,
      );
    } catch (e) {
      s.erro = e instanceof Error ? e.message : String(e);
      throw e;
    } finally {
      s.rodando = false;
      s.terminado_em = new Date().toISOString();
      await salvarChave(this.prisma, ESPELHO_PRODUTOS.ultima, JSON.stringify(s)).catch(
        () => undefined,
      );
    }
    return s;
  }

  /** Monta a condição de leitura no ERP e a remoção restrita ao escopo. */
  private async planoDoEscopo(escopo: EscopoCarga): Promise<PlanoEscopo> {
    if ('codprod' in escopo) {
      const cod = escopo.codprod;
      return {
        condicao: `${ATIVO_REVENDA_SQL} AND this.CODPROD = ?`,
        parametros: [{ valor: cod, tipo: 'I' }],
        limpar: (origem, inicio) => this.apagarEscopo(origem, inicio, Prisma.sql`codprod = ${cod}`),
      };
    }
    if ('marca' in escopo) {
      const marca = escopo.marca;
      return {
        condicao: `${ATIVO_REVENDA_SQL} AND this.MARCA = ?`,
        parametros: [{ valor: marca, tipo: 'S' }],
        limpar: (origem, inicio) => this.apagarEscopo(origem, inicio, Prisma.sql`marca = ${marca}`),
      };
    }
    const codigos = await this.codigosDoGrupo(escopo.codgrupoprod);
    return {
      condicao: `${ATIVO_REVENDA_SQL} AND this.CODGRUPOPROD IN (${codigos.join(',')})`,
      parametros: [],
      limpar: (origem, inicio) =>
        this.apagarEscopo(origem, inicio, Prisma.sql`codgrupoprod = ANY(${codigos}::int[])`),
    };
  }

  /** Subárvore do grupo; recusa grupo fora dos liberados. */
  private async codigosDoGrupo(codgrupoprod: number): Promise<number[]> {
    if (!this.grupos) return [codgrupoprod];
    const permitidos = await this.grupos.permitidos();
    if (!permitidos) return [...descendentes(await this.grupos.arvore(), [codgrupoprod])];
    const sub = (await this.grupos.subarvore(codgrupoprod)) ?? [];
    if (!sub.length) {
      throw new BadRequestException('Grupo não está entre os liberados.');
    }
    return sub;
  }

  /** Remove do espelho só o que casa com o escopo e não veio nesta rodada. */
  private async apagarEscopo(origem: string, inicio: Date, escopoSql: Prisma.Sql): Promise<number> {
    const r = await this.prisma.$executeRaw`
      DELETE FROM erp_produtos
       WHERE origem = ${origem} AND ${escopoSql} AND sincronizado_em < ${inicio}`;
    return Number(r);
  }

  private async rodar(forcarCompleta: boolean): Promise<StatusEspelho> {
    const s: StatusEspelho = { ...VAZIO, rodando: true, iniciado_em: new Date().toISOString() };
    this.status = s;
    const inicio = new Date();
    try {
      const origem = origemGateway();
      if (!origem) throw new Error('API Gateway do Sankhya não configurada.');
      this.permitidos = (await this.grupos?.permitidos()) ?? null;
      const marco = forcarCompleta ? null : await this.marcoValido(origem);
      if (marco) {
        s.tipo = 'alteracoes';
        await this.alteracoes(origem, marco, s);
      } else {
        s.tipo = 'completa';
        await this.completa(origem, forcarCompleta, s);
        await salvarChave(this.prisma, ESPELHO_PRODUTOS.completa, new Date().toISOString());
        await salvarChave(this.prisma, ESPELHO_PRODUTOS.origem, origem);
      }
      await salvarChave(
        this.prisma,
        ESPELHO_PRODUTOS.marco,
        dataHoraErp(new Date(inicio.getTime() - FOLGA_MARCO_MS)),
      );
      this.logger.log(
        `Espelho de produtos (${s.tipo}): ${s.lidos} lidos, ${s.gravados} gravados, ${s.removidos} removidos`,
      );
    } catch (e) {
      s.erro = e instanceof Error ? e.message : String(e);
      throw e;
    } finally {
      s.rodando = false;
      s.terminado_em = new Date().toISOString();
      await salvarChave(this.prisma, ESPELHO_PRODUTOS.ultima, JSON.stringify(s)).catch(
        () => undefined,
      );
    }
    return s;
  }

  /** Marco das alterações; null pede carga completa. */
  private async marcoValido(origem: string): Promise<string | null> {
    const [o, completa, marco, parcial] = await Promise.all([
      lerChave(this.prisma, ESPELHO_PRODUTOS.origem),
      lerChave(this.prisma, ESPELHO_PRODUTOS.completa),
      lerChave(this.prisma, ESPELHO_PRODUTOS.marco),
      lerChave(this.prisma, ESPELHO_PRODUTOS.parcial),
    ]);
    if (o !== origem || !completa || !marco || parcial) return null;
    if (Date.now() - Date.parse(completa) > VALIDADE_COMPLETA_MS) return null;
    return /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/.test(marco) ? marco : null;
  }

  private async completa(origem: string, recomecar: boolean, s: StatusEspelho) {
    // Retoma a carga interrompida (reinício da API) do mesmo Gateway.
    const parcial = recomecar ? null : await lerJson(this.prisma, ESPELHO_PRODUTOS.parcial);
    const retomar =
      parcial && parcial.origem === origem && typeof parcial.inicio === 'string'
        ? (parcial as { origem: string; inicio: string; cursor: number })
        : null;
    // TIMESTAMP(0): sem milissegundos, senão o arredondamento para baixo
    // faz a limpeza do fim apagar as linhas recém-gravadas.
    const inicio = semMilissegundos(retomar ? new Date(retomar.inicio) : new Date());
    let cursor = retomar ? Number(retomar.cursor) || 0 : 0;

    for (let n = 0; ; n++) {
      const { linhas, temMais } = await this.lr.pagina(
        {
          fundo: true,
          entidade: 'Produto',
          campos: CAMPOS_PRODUTO,
          expressao: `this.ATIVO = 'S' AND this.USOPROD = 'R' AND this.CODPROD > ?`,
          parametros: [{ valor: cursor, tipo: 'I' }],
          ordem: 'this.CODPROD',
        },
        0,
      );
      if (!linhas.length) break;
      await this.gravarPagina(origem, linhas, s);
      cursor = Math.max(...linhas.map((l) => Number(l.CODPROD)));
      if (n % PAGINAS_POR_PONTO === 0) {
        await salvarChave(
          this.prisma,
          ESPELHO_PRODUTOS.parcial,
          JSON.stringify({ origem, inicio: inicio.toISOString(), cursor }),
        );
      }
      if (!temMais) break;
    }

    const removidos = await this.prisma.$executeRaw`
      DELETE FROM erp_produtos
       WHERE origem <> ${origem} OR sincronizado_em < ${inicio}`;
    s.removidos += Number(removidos);
    await this.prisma.settings.deleteMany({ where: { chave: ESPELHO_PRODUTOS.parcial } });
  }

  /**
   * Alterados desde o marco, em duas leituras separadas: produto com DTALTER
   * novo e produto com preço (TGFEXC.DHALTREG) novo. Juntas, num OR com
   * subconsulta, levavam ~17 s no sandbox; separadas, ~1,3 s + ~0,5 s.
   */
  private async alteracoes(origem: string, marco: string, s: StatusEspelho) {
    const marcoErp = { valor: marco, tipo: 'S' as const };
    const vistos = new Set<number>();
    await this.porCursor(
      "this.DTALTER >= TO_DATE(?, 'DD/MM/YYYY HH24:MI:SS')",
      [marcoErp],
      async (linhas) => {
        linhas.forEach((l) => vistos.add(Number(l.CODPROD)));
        await this.gravarAlterados(origem, linhas, s);
      },
    );

    const precos = await this.erp.todas({
      entidade: 'Excecao',
      campos: 'CODPROD',
      expressao: "this.DHALTREG >= TO_DATE(?, 'DD/MM/YYYY HH24:MI:SS')",
      parametros: [marcoErp],
      ordem: 'this.CODPROD',
    });
    const faltam = idsValidos(precos.map((l) => Number(l.CODPROD))).filter((c) => !vistos.has(c));
    for (let i = 0; i < faltam.length; i += 500) {
      await this.porCursor(
        `this.CODPROD IN (${faltam.slice(i, i + 500).join(',')})`,
        [],
        (linhas) => this.gravarAlterados(origem, linhas, s),
      );
    }
  }

  /** Lê o Produto pela condição, em páginas com cursor de CODPROD. */
  private async porCursor(
    condicao: string,
    parametros: { valor: string | number; tipo: 'S' | 'I' }[],
    usar: (linhas: LinhaLR[]) => Promise<void>,
  ) {
    let cursor = 0;
    for (;;) {
      const { linhas, temMais } = await this.lr.pagina(
        {
          fundo: true,
          entidade: 'Produto',
          campos: CAMPOS_PRODUTO,
          expressao: `${condicao} AND this.CODPROD > ?`,
          parametros: [...parametros, { valor: cursor, tipo: 'I' }],
          ordem: 'this.CODPROD',
        },
        0,
      );
      if (!linhas.length) break;
      await usar(linhas);
      cursor = Math.max(...linhas.map((l) => Number(l.CODPROD)));
      if (!temMais) break;
    }
  }

  /** Grava os ativos de revenda e tira do espelho quem deixou de ser. */
  private async gravarAlterados(origem: string, linhas: LinhaLR[], s: StatusEspelho) {
    await this.gravarPagina(origem, linhas, s);
    const fora = linhas.filter((l) => !this.entra(l)).map((l) => Number(l.CODPROD));
    if (fora.length) {
      const r = await this.prisma.erp_produtos.deleteMany({ where: { codprod: { in: fora } } });
      s.removidos += r.count;
    }
  }

  /** Grava os ativos de revenda de uma página, com códigos e preço base. */
  private async gravarPagina(origem: string, linhas: LinhaLR[], s: StatusEspelho) {
    s.lidos += linhas.length;
    const ativos = linhas.filter(this.entra);
    if (!ativos.length) return;
    const ids = idsValidos(ativos.map((l) => Number(l.CODPROD)));
    const [codigos, precos] = [await this.codigosDe(ids), await this.erp.precosDaTabela(0, ids)];
    const agora = new Date();
    const valores = ativos.map((l) => {
      const c = Number(l.CODPROD);
      const r = linhaEspelho(l, codigos.get(c) ?? [], precos.get(c) ?? null);
      return Prisma.sql`(${r.codprod}, ${origem}, ${r.descrprod}, ${r.referencia}, ${r.refforn},
        ${r.marca}, ${r.codvol}, ${r.agrupmin}, ${r.impoe_agrup}, ${r.codgrupoprod},
        ${r.preco_base}, ${r.descr_norm}, ${r.marca_norm}, ${r.busca}, ${r.codigos},
        ${r.alterado_erp}, ${agora}, ${agora}, ${r.pesobruto}, ${r.pesoliq}, ${r.altura},
        ${r.largura}, ${r.espessura}, TRUE)`;
    });
    await this.prisma.$executeRaw`
      INSERT INTO erp_produtos (codprod, origem, descrprod, referencia, refforn, marca, codvol,
        agrupmin, impoe_agrup, codgrupoprod, preco_base, descr_norm, marca_norm, busca, codigos,
        alterado_erp, atualizado_em, sincronizado_em, pesobruto, pesoliq, altura, largura,
        espessura, medidas_lidas)
      VALUES ${Prisma.join(valores)}
      ON CONFLICT (codprod) DO UPDATE SET
        origem = EXCLUDED.origem, descrprod = EXCLUDED.descrprod,
        referencia = EXCLUDED.referencia, refforn = EXCLUDED.refforn, marca = EXCLUDED.marca,
        codvol = EXCLUDED.codvol, agrupmin = EXCLUDED.agrupmin,
        impoe_agrup = EXCLUDED.impoe_agrup, codgrupoprod = EXCLUDED.codgrupoprod,
        preco_base = EXCLUDED.preco_base, descr_norm = EXCLUDED.descr_norm,
        marca_norm = EXCLUDED.marca_norm, busca = EXCLUDED.busca, codigos = EXCLUDED.codigos,
        alterado_erp = EXCLUDED.alterado_erp,
        pesobruto = EXCLUDED.pesobruto, pesoliq = EXCLUDED.pesoliq, altura = EXCLUDED.altura,
        largura = EXCLUDED.largura, espessura = EXCLUDED.espessura, medidas_lidas = TRUE,
        atualizado_em = CASE
          WHEN (erp_produtos.descrprod, erp_produtos.referencia, erp_produtos.marca,
                erp_produtos.codvol, erp_produtos.agrupmin, erp_produtos.impoe_agrup,
                erp_produtos.preco_base, erp_produtos.codigos, erp_produtos.origem)
               IS DISTINCT FROM
               (EXCLUDED.descrprod, EXCLUDED.referencia, EXCLUDED.marca, EXCLUDED.codvol,
                EXCLUDED.agrupmin, EXCLUDED.impoe_agrup, EXCLUDED.preco_base,
                EXCLUDED.codigos, EXCLUDED.origem)
          THEN EXCLUDED.atualizado_em ELSE erp_produtos.atualizado_em END,
        sincronizado_em = EXCLUDED.sincronizado_em`;
    s.gravados += ativos.length;
  }

  /** Códigos de barras (TGFBAR) e no fornecedor (TGFPAP) de cada produto. */
  async codigosDe(ids: number[]): Promise<Map<number, string[]>> {
    const mapa = new Map<number, string[]>();
    if (!ids.length) return mapa;
    const add = (c: number, v: string | null | undefined) => {
      if (!v?.trim()) return;
      const lista = mapa.get(c) ?? [];
      lista.push(v);
      mapa.set(c, lista);
    };
    const lista = ids.join(',');
    const barras = await this.erp.todas({
      entidade: 'CodigoBarras',
      campos: 'CODPROD,CODBARRA',
      expressao: `this.CODPROD IN (${lista})`,
      ordem: 'this.CODPROD',
    });
    for (const l of barras) add(Number(l.CODPROD), l.CODBARRA);
    const parceiros = await this.erp.todas({
      entidade: 'RelacionamentoParceiroProduto',
      campos: 'CODPROD,CODPROPARC,CODBARRAPARC',
      expressao: `this.CODPROD IN (${lista})`,
      ordem: 'this.CODPROD',
    });
    for (const l of parceiros) {
      add(Number(l.CODPROD), l.CODPROPARC);
      add(Number(l.CODPROD), l.CODBARRAPARC);
    }
    return mapa;
  }
}
