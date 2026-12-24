import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  Optional,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { configGateway } from '../erp-gateway/gateway-config.store';
import { LinhaLR, LoadRecordsService } from '../erp-gateway/load-records.service';
import { origemGateway } from '../erp-gateway/vendedores-gateway.service';
import { CatalogoErpService, idsValidos } from './catalogo-erp.service';
import { GruposLiberadosService } from './grupos-liberados.service';
import { limparCodigo, normalizar } from './normalizar';

export const ESPELHO_PRODUTOS = {
  /** Hora do ERP (dd/mm/aaaa hh:mi:ss) do início da última rodada que terminou bem. */
  marco: 'gw_produtos_marco',
  /** Fim (ISO) da última carga completa. */
  completa: 'gw_produtos_completa',
  /** Gateway a que o espelho se refere. */
  origem: 'gw_produtos_origem',
  /** Carga completa em andamento (JSON {inicio, cursor}), para retomar depois de reiniciar. */
  parcial: 'gw_produtos_parcial',
  /** Resumo da última rodada (JSON). */
  ultima: 'gw_produtos_ultima',
  /** Fim (ISO) da última leitura completa do saldo. */
  estoque: 'gw_estoque_completa',
  ultimaEstoque: 'gw_estoque_ultima',
} as const;

/** Carga completa dos produtos ao menos uma vez por dia. */
const VALIDADE_COMPLETA_MS = 24 * 60 * 60_000;
/** Folga no marco: relógio do ERP e gravações em andamento. */
const FOLGA_MARCO_MS = 10 * 60_000;
/** Grava o cursor da carga completa a cada tantas páginas. */
const PAGINAS_POR_PONTO = 10;
const FUSO_ERP = process.env.GATEWAY_FUSO || 'America/Sao_Paulo';

const CAMPOS_PRODUTO =
  'CODPROD,DESCRPROD,REFERENCIA,REFFORN,MARCA,CODVOL,AGRUPMIN,USAIMPAGRUPMIN,ATIVO,USOPROD,CODGRUPOPROD,DTALTER,' +
  'PESOBRUTO,PESOLIQ,ALTURA,LARGURA,ESPESSURA';

export type StatusEspelho = {
  rodando: boolean;
  tipo: 'completa' | 'alteracoes' | null;
  iniciado_em: string | null;
  terminado_em: string | null;
  lidos: number;
  gravados: number;
  removidos: number;
  erro: string | null;
};

const VAZIO: StatusEspelho = {
  rodando: false,
  tipo: null,
  iniciado_em: null,
  terminado_em: null,
  lidos: 0,
  gravados: 0,
  removidos: 0,
  erro: null,
};

/** dd/mm/aaaa hh:mi:ss na hora do ERP. */
export function dataHoraErp(d: Date, fuso = FUSO_ERP): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: fuso,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}:${p.second}`;
}

export type LinhaEspelho = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  refforn: string | null;
  marca: string | null;
  codvol: string | null;
  agrupmin: number | null;
  impoe_agrup: boolean;
  codgrupoprod: number | null;
  preco_base: number | null;
  descr_norm: string;
  marca_norm: string;
  busca: string;
  codigos: string;
  alterado_erp: string | null;
  /** kg; null = vazio ou zero no ERP. */
  pesobruto: number | null;
  pesoliq: number | null;
  /** mm. */
  altura: number | null;
  largura: number | null;
  espessura: number | null;
};

/** Número positivo do ERP, ou null (vazio, zero, negativo ou lixo). */
const positivo = (v: string | null | undefined): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const corta = (v: string | null | undefined, max: number) => {
  const s = v?.trim();
  return s ? s.slice(0, max) : null;
};

/** Linha do espelho a partir do Produto do loadRecords. */
export function linhaEspelho(
  l: LinhaLR,
  codigosExtras: string[],
  preco: number | null,
): LinhaEspelho {
  const descr = corta(l.DESCRPROD, 300);
  const marca = corta(l.MARCA, 100);
  const ref = corta(l.REFERENCIA, 100);
  const refforn = corta(l.REFFORN, 100);
  const agrup = Number(l.AGRUPMIN);
  const codigos = [...new Set([ref, refforn, ...codigosExtras].map(limparCodigo).filter(Boolean))];
  return {
    codprod: Number(l.CODPROD),
    descrprod: descr,
    referencia: ref,
    refforn,
    marca,
    codvol: corta(l.CODVOL, 10),
    agrupmin: Number.isFinite(agrup) && l.AGRUPMIN != null ? agrup : null,
    impoe_agrup: (l.USAIMPAGRUPMIN ?? 'N') === 'S',
    codgrupoprod: l.CODGRUPOPROD != null && l.CODGRUPOPROD !== '' ? Number(l.CODGRUPOPROD) : null,
    preco_base: preco,
    descr_norm: normalizar(descr).slice(0, 300),
    marca_norm: normalizar(marca).slice(0, 100),
    busca: normalizar([descr, marca, ref, refforn].filter(Boolean).join(' ')),
    codigos: codigos.join(' '),
    alterado_erp: corta(l.DTALTER, 19),
    pesobruto: positivo(l.PESOBRUTO),
    pesoliq: positivo(l.PESOLIQ),
    altura: positivo(l.ALTURA),
    largura: positivo(l.LARGURA),
    espessura: positivo(l.ESPESSURA),
  };
}

const ativoRevenda = (l: LinhaLR) => l.ATIVO === 'S' && l.USOPROD === 'R';

/**
 * Espelho no Postgres dos produtos ativos de revenda (`erp_produtos`) e do
 * saldo (`erp_estoque`), alimentado pela API Gateway (loadRecords).
 *
 * Por que existe: a busca de produto pelo loadRecords levou de 3,9 s a 7,4 s
 * por página no sandbox, e a carga offline do app pede o catálogo e o saldo
 * inteiros, o que não cabe em chamadas de 50 linhas.
 *
 * - **Produtos, carga completa** (primeira vez, uma vez por dia, botão do
 *   painel ou troca de Gateway): percorre o Produto por CODPROD, 50 por vez,
 *   com os códigos de barras (CodigoBarras), os códigos no fornecedor
 *   (RelacionamentoParceiroProduto) e o preço da tabela 0 (Excecao). Retoma
 *   do cursor depois de reiniciar. No fim apaga o que não veio.
 * - **Produtos, alterações** (a cada GATEWAY_PRODUTOS_SYNC_MIN, padrão 15):
 *   os alterados (DTALTER) ou com preço alterado (TGFEXC.DHALTREG) desde a
 *   última rodada. Quem deixou de ser ativo de revenda sai.
 * - **Saldo** (a cada GATEWAY_ESTOQUE_SYNC_MIN, padrão 360): relê a TGFEST
 *   inteira (só saldo ou reserva diferentes de zero) e apaga o que não veio.
 *
 * Código de barras ou do fornecedor novo, sem alteração no produto, só entra
 * na carga completa seguinte.
 */
@Injectable()
export class EspelhoProdutosService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EspelhoProdutosService.name);
  private timers: NodeJS.Timeout[] = [];
  private execucao: Promise<StatusEspelho> | null = null;
  private execucaoEstoque: Promise<StatusEspelho> | null = null;
  private status: StatusEspelho = { ...VAZIO };
  private statusEstoque: StatusEspelho = { ...VAZIO };

  /** Grupos permitidos nesta execução; null = sem lista de grupos liberados. */
  private permitidos: Set<number> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly lr: LoadRecordsService,
    private readonly erp: CatalogoErpService,
    @Optional() private readonly grupos?: GruposLiberadosService,
  ) {}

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

  onModuleInit(): void {
    const agendar = (env: string, padrao: number, f: () => Promise<unknown>, nome: string) => {
      const v = process.env[env];
      const minutos = v === undefined || v === '' ? padrao : Number(v);
      if (!(minutos > 0)) return;
      const rodar = () => {
        if (!configGateway()) return;
        f().catch((e: Error) => this.logger.warn(`${nome} falhou: ${e.message}`));
      };
      const t = setInterval(rodar, minutos * 60_000);
      t.unref();
      const primeira = setTimeout(rodar, 120_000);
      primeira.unref();
      this.timers.push(t, primeira);
    };
    agendar('GATEWAY_PRODUTOS_SYNC_MIN', 15, () => this.sincronizar(), 'Espelho de produtos');
    agendar('GATEWAY_ESTOQUE_SYNC_MIN', 360, () => this.sincronizarEstoque(), 'Espelho de estoque');
  }

  onModuleDestroy(): void {
    this.timers.forEach((t) => clearTimeout(t));
  }

  /** O espelho já tem uma carga completa deste Gateway (a busca pode usá-lo). */
  async pronto(): Promise<boolean> {
    const origem = origemGateway();
    if (!origem) return false;
    const [o, c] = await Promise.all([
      this.lerChave(ESPELHO_PRODUTOS.origem),
      this.lerChave(ESPELHO_PRODUTOS.completa),
    ]);
    return o === origem && !!c;
  }

  async ver() {
    const origem = origemGateway();
    const [produtos, estoque, completa, estoqueEm, ultima, ultimaEstoque] = await Promise.all([
      origem ? this.prisma.erp_produtos.count({ where: { origem } }) : 0,
      origem ? this.prisma.erp_estoque.count({ where: { origem } }) : 0,
      this.lerChave(ESPELHO_PRODUTOS.completa),
      this.lerChave(ESPELHO_PRODUTOS.estoque),
      this.status.iniciado_em ? this.status : this.lerJson(ESPELHO_PRODUTOS.ultima),
      this.statusEstoque.iniciado_em
        ? this.statusEstoque
        : this.lerJson(ESPELHO_PRODUTOS.ultimaEstoque),
    ]);
    return {
      configurado: !!origem,
      produtos,
      estoque,
      ultima_completa: completa,
      ultimo_estoque: estoqueEm,
      ultima,
      ultima_estoque: ultimaEstoque,
    };
  }

  /** Botão do painel: começa em segundo plano. */
  async iniciar(opcoes: { completa?: boolean; estoque?: boolean }) {
    if (!configGateway()) {
      throw new BadRequestException('Configure a API Gateway do Sankhya antes.');
    }
    if (opcoes.estoque) void this.sincronizarEstoque().catch(() => undefined);
    else void this.sincronizar(opcoes.completa === true).catch(() => undefined);
    return this.ver();
  }

  sincronizar(forcarCompleta = false): Promise<StatusEspelho> {
    if (!this.execucao) {
      this.execucao = this.rodar(forcarCompleta).finally(() => {
        this.execucao = null;
      });
    }
    return this.execucao;
  }

  sincronizarEstoque(): Promise<StatusEspelho> {
    if (!this.execucaoEstoque) {
      this.execucaoEstoque = this.rodarEstoque().finally(() => {
        this.execucaoEstoque = null;
      });
    }
    return this.execucaoEstoque;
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
        await this.salvarChave(ESPELHO_PRODUTOS.completa, new Date().toISOString());
        await this.salvarChave(ESPELHO_PRODUTOS.origem, origem);
      }
      await this.salvarChave(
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
      await this.salvarChave(ESPELHO_PRODUTOS.ultima, JSON.stringify(s)).catch(() => undefined);
    }
    return s;
  }

  /** Marco das alterações; null pede carga completa. */
  private async marcoValido(origem: string): Promise<string | null> {
    const [o, completa, marco, parcial] = await Promise.all([
      this.lerChave(ESPELHO_PRODUTOS.origem),
      this.lerChave(ESPELHO_PRODUTOS.completa),
      this.lerChave(ESPELHO_PRODUTOS.marco),
      this.lerChave(ESPELHO_PRODUTOS.parcial),
    ]);
    if (o !== origem || !completa || !marco || parcial) return null;
    if (Date.now() - Date.parse(completa) > VALIDADE_COMPLETA_MS) return null;
    return /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/.test(marco) ? marco : null;
  }

  private async completa(origem: string, recomecar: boolean, s: StatusEspelho) {
    // Retoma a carga interrompida (reinício da API) do mesmo Gateway.
    const parcial = recomecar ? null : await this.lerJson(ESPELHO_PRODUTOS.parcial);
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
        await this.salvarChave(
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

  private async rodarEstoque(): Promise<StatusEspelho> {
    const s: StatusEspelho = {
      ...VAZIO,
      tipo: 'completa',
      rodando: true,
      iniciado_em: new Date().toISOString(),
    };
    this.statusEstoque = s;
    // TIMESTAMP(0): ver a carga completa de produtos.
    const inicio = semMilissegundos(new Date());
    try {
      const origem = origemGateway();
      if (!origem) throw new Error('API Gateway do Sankhya não configurada.');
      let cursor = 0;
      for (;;) {
        const r = await this.lr.pagina(
          {
            fundo: true,
            entidade: 'Estoque',
            campos: 'CODPROD,CODEMP,CODLOCAL,ESTOQUE,RESERVADO',
            expressao: '(this.ESTOQUE <> 0 OR this.RESERVADO <> 0) AND this.CODPROD > ?',
            parametros: [{ valor: cursor, tipo: 'I' }],
            ordem: 'this.CODPROD, this.CODEMP, this.CODLOCAL',
          },
          0,
        );
        if (!r.linhas.length) break;
        let linhas = r.linhas;
        const ultimo = Number(linhas[linhas.length - 1].CODPROD);
        if (r.temMais) {
          // O último produto da página pode continuar na próxima: ele é lido
          // inteiro à parte, e o cursor passa dele.
          linhas = linhas.filter((l) => Number(l.CODPROD) !== ultimo);
          linhas.push(
            ...(await this.erp.todas(
              {
                entidade: 'Estoque',
                campos: 'CODPROD,CODEMP,CODLOCAL,ESTOQUE,RESERVADO',
                expressao: '(this.ESTOQUE <> 0 OR this.RESERVADO <> 0) AND this.CODPROD = ?',
                parametros: [{ valor: ultimo, tipo: 'I' }],
                ordem: 'this.CODEMP, this.CODLOCAL',
              },
              100,
            )),
          );
        }
        await this.gravarEstoque(origem, linhas, inicio);
        s.lidos += linhas.length;
        cursor = ultimo;
        if (!r.temMais) break;
      }
      const removidos = await this.prisma.$executeRaw`
        DELETE FROM erp_estoque WHERE origem <> ${origem} OR sincronizado_em < ${inicio}`;
      s.removidos = Number(removidos);
      await this.salvarChave(ESPELHO_PRODUTOS.estoque, new Date().toISOString());
      this.logger.log(`Espelho de estoque: ${s.lidos} linhas, ${s.gravados} gravadas`);
    } catch (e) {
      s.erro = e instanceof Error ? e.message : String(e);
      throw e;
    } finally {
      s.rodando = false;
      s.terminado_em = new Date().toISOString();
      await this.salvarChave(ESPELHO_PRODUTOS.ultimaEstoque, JSON.stringify(s)).catch(
        () => undefined,
      );
    }
    return s;
  }

  /** Soma por produto, empresa e local (a TGFEST tem mais chaves) e grava. */
  private async gravarEstoque(origem: string, linhas: LinhaLR[], quando: Date) {
    const soma = somarEstoque(linhas);
    if (!soma.length) return;
    const valores = soma.map(
      (e) =>
        Prisma.sql`(${e.codprod}, ${e.codemp}, ${e.codlocal}, ${e.estoque}, ${e.reservado}, ${origem}, ${quando})`,
    );
    await this.prisma.$executeRaw`
      INSERT INTO erp_estoque (codprod, codemp, codlocal, estoque, reservado, origem, sincronizado_em)
      VALUES ${Prisma.join(valores)}
      ON CONFLICT (codprod, codemp, codlocal) DO UPDATE SET
        estoque = EXCLUDED.estoque, reservado = EXCLUDED.reservado,
        origem = EXCLUDED.origem, sincronizado_em = EXCLUDED.sincronizado_em`;
    this.statusEstoque.gravados += soma.length;
  }

  private async lerChave(chave: string): Promise<string | null> {
    const l = await this.prisma.settings.findUnique({ where: { chave } });
    return l?.valor ?? null;
  }

  private async lerJson(chave: string): Promise<Record<string, unknown> | null> {
    const v = await this.lerChave(chave);
    if (!v) return null;
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  }

  private async salvarChave(chave: string, valor: string) {
    await this.prisma.settings.upsert({
      where: { chave },
      create: { chave, valor },
      update: { valor, updated_at: new Date() },
    });
  }
}

export function somarEstoque(linhas: LinhaLR[]) {
  const mapa = new Map<
    string,
    { codprod: number; codemp: number; codlocal: number; estoque: number; reservado: number }
  >();
  for (const l of linhas) {
    const chave = `${l.CODPROD}|${l.CODEMP}|${l.CODLOCAL}`;
    const e = mapa.get(chave) ?? {
      codprod: Number(l.CODPROD),
      codemp: Number(l.CODEMP),
      codlocal: Number(l.CODLOCAL),
      estoque: 0,
      reservado: 0,
    };
    e.estoque += Number(l.ESTOQUE) || 0;
    e.reservado += Number(l.RESERVADO) || 0;
    mapa.set(chave, e);
  }
  return [...mapa.values()];
}

/** Para comparar com colunas TIMESTAMP(0), que não guardam milissegundos. */
export function semMilissegundos(d: Date): Date {
  const r = new Date(d.getTime());
  r.setMilliseconds(0);
  return r;
}
