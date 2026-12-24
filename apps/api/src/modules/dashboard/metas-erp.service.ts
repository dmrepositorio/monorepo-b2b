import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { DatasetSaveService, type ValorDS } from '../erp-gateway/dataset-save.service';
import { LinhaLR, LoadRecordsService } from '../erp-gateway/load-records.service';
import { formatarMes, limitesMes, type PeriodoMes } from './periodo';

/**
 * O Sankhya tem duas tabelas de meta com os mesmos campos: a TGMMET (entidade
 * `MetaAtual`, das Metas Simplificadas) e a antiga TGFMET (`Meta`). Cada
 * empresa usa uma; na SV Assistec a TGFMET nem abre (ORA-00904 CODVOL).
 */
export const ENTIDADES_META = ['MetaAtual', 'Meta'] as const;
export type EntidadeMeta = (typeof ENTIDADES_META)[number];

/** Meta de um vendedor num mês. */
export type MetaMes = {
  valor: number;
  /** Fatia do vendedor na meta do mês, como o Sankhya guarda (0 a 100). */
  percentual: number;
  /** Falso = o ERP detalha a meta em mais de uma linha (produto, empresa...). */
  editavel: boolean;
};

export type MetasAno = {
  ano: number;
  /** Primeiro mês que aceita alteração (1 a 12); 13 = ano só para consulta. */
  primeiro_mes_editavel: number;
  /** `meses[0]` é janeiro. Só vendedores com alguma linha no ano. */
  vendedores: { codvend: number; meses: MetaMes[] }[];
};

export type AlteracaoMeta = { codvend: number; mes: number; valor: number; anterior: number };

export type QuemGrava = { id: number | null; nome: string };

/** Por quanto tempo vale a descoberta de qual tabela a empresa usa. */
const VALIDADE_ENTIDADE_MS = 6 * 60 * 60_000;
const MAX_PAGINAS = 60;
export const META_MAXIMA = 999_999_999.99;

/** Erro que diz "esta tabela não serve aqui", e não uma falha passageira. */
const TABELA_NAO_SERVE = /ORA-00904|ORA-00942|persist[eê]ncia|n[aã]o autorizado/i;

const cent = (v: number) => Math.round(v * 100) / 100;
const num = (v: string | null | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const br = (iso: string) => iso.split('-').reverse().join('/');

/**
 * Chave completa da linha. Pedindo só estes campos, o loadRecords acrescenta
 * sozinho os demais da chave primária (CODEMP, CODPROD, CODCENCUS...).
 */
const CAMPOS = 'CODMETA,DTREF,CODVEND,PREVREC';
/** Só a TGMMET (Metas Simplificadas) divide a meta do mês em percentuais. */
const camposDe = (e: EntidadeMeta) => (e === 'MetaAtual' ? `${CAMPOS},PERCENTUAL` : CAMPOS);

const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

@Injectable()
export class MetasErpService {
  private readonly log = new Logger(MetasErpService.name);
  private achada: { entidade: EntidadeMeta; vence: number } | null = null;
  agora = () => Date.now();

  constructor(
    private readonly lr: LoadRecordsService,
    private readonly prisma: PrismaService,
    private readonly ds: DatasetSaveService,
  ) {}

  /** Meta do vendedor no mês: soma das linhas dele (0 = sem meta). */
  async doVendedor(codvend: number, periodo: PeriodoMes): Promise<number> {
    const { inicio, proximo } = limitesMes(periodo);
    const linhas = await this.linhas(await this.entidade(), inicio, proximo, codvend);
    return cent(linhas.reduce((s, l) => s + num(l.PREVREC), 0));
  }

  /** Os 12 meses do ano, por vendedor. */
  async doAno(ano: number): Promise<MetasAno> {
    const linhas = await this.linhas(await this.entidade(), `${ano}-01-01`, `${ano + 1}-01-01`);
    return this.montarAno(ano, linhas);
  }

  /**
   * Grava metas do ano como a tela Metas Simplificadas de Vendas do Sankhya
   * (`MetaSimplificadaSP.incluirMetas`, conferido na 4.36): valor e percentual
   * juntos, e só do mês atual em diante. O percentual é a fatia do vendedor na
   * soma do mês, então mudar um valor refaz o de todos naquele mês. Sem ele, o
   * Sankhya apagaria a meta: ao confirmar a grade, remove quem tem 0%.
   *
   * Zero tira a meta, sem apagar a linha. Se algum valor mudou no ERP desde
   * que a tela leu (`anterior`), recusa tudo com 409. Grava um mês por
   * chamada: se falhar no meio, cada mês fica inteiro.
   */
  async gravarAno(ano: number, alteracoes: AlteracaoMeta[], quem: QuemGrava): Promise<MetasAno> {
    if (!this.ds.disponivel) {
      throw new BadRequestException('API Gateway do Sankhya não configurada.');
    }
    const primeiro = this.primeiroMesEditavel(ano);
    const vistos = new Set<string>();
    for (const a of alteracoes) {
      if (a.mes < primeiro) {
        throw new BadRequestException(
          'O Sankhya não deixa alterar metas de meses anteriores ao atual.',
        );
      }
      const v = cent(a.valor);
      if (!Number.isFinite(v) || v < 0 || v > META_MAXIMA) {
        throw new BadRequestException('Informe metas entre 0 e 999.999.999,99.');
      }
      const k = `${a.codvend}:${a.mes}`;
      if (vistos.has(k)) throw new BadRequestException('Meta repetida para o mesmo vendedor e mês.');
      vistos.add(k);
    }

    const entidade = await this.entidade();
    const ler = () => this.linhas(entidade, `${ano}-01-01`, `${ano + 1}-01-01`);
    const antes = await ler();
    const doMes = (linhas: LinhaLR[], mes: number) => linhas.filter((l) => mesDe(l) === mes);
    const valorDe = (linhas: LinhaLR[], a: { codvend: number; mes: number }) =>
      cent(
        doMes(linhas, a.mes)
          .filter((l) => Number(l.CODVEND) === a.codvend)
          .reduce((s, l) => s + num(l.PREVREC), 0),
      );

    const mudaram = alteracoes.filter((a) => valorDe(antes, a) !== cent(a.anterior));
    if (mudaram.length) {
      const [m] = mudaram;
      throw new ConflictException({
        message:
          `${mudaram.length === 1 ? 'Uma meta mudou' : `${mudaram.length} metas mudaram`} no Sankhya depois que a tela foi aberta` +
          ` (vendedor ${m.codvend}, ${MESES[m.mes - 1]}: agora ${reais(valorDe(antes, m))}). Nada foi gravado. Confira e tente de novo.`,
      });
    }
    const mudar = alteracoes.filter((a) => valorDe(antes, a) !== cent(a.valor));
    if (!mudar.length) return this.montarAno(ano, antes);
    const dividida = mudar.find(
      (a) => doMes(antes, a.mes).filter((l) => Number(l.CODVEND) === a.codvend).length > 1,
    );
    if (dividida) {
      throw new BadRequestException(
        `No Sankhya, a meta do vendedor ${dividida.codvend} em ${MESES[dividida.mes - 1]} está dividida em mais de uma linha. Altere por lá.`,
      );
    }

    const temNova = mudar.some(
      (a) => !doMes(antes, a.mes).some((l) => Number(l.CODVEND) === a.codvend),
    );
    const chaveNova = temNova ? await this.chaveNova(entidade) : {};
    const camposChave = Object.keys(antes[0] ? chaveDe(antes[0]) : { ...chaveNova, DTREF: '', CODVEND: 0 });

    let falha: unknown;
    try {
      for (const mes of [...new Set(mudar.map((a) => a.mes))].sort((a, b) => a - b)) {
        const novos = new Map(mudar.filter((a) => a.mes === mes).map((a) => [a.codvend, cent(a.valor)]));
        await this.ds.gravarVarios(
          entidade,
          camposChave,
          registrosDoMes(entidade, { ano, mes }, doMes(antes, mes), novos, chaveNova),
        );
      }
    } catch (e) {
      falha = e;
    }

    // Relê mesmo depois de falha: alguns meses podem ter sido gravados.
    const depois = await ler();
    const gravadas = mudar.filter((a) => valorDe(depois, a) !== valorDe(antes, a));
    if (gravadas.length) {
      await this.prisma.meta_log.createMany({
        data: gravadas.map((a) => ({
          codvend: a.codvend,
          mes: formatarMes({ ano, mes: a.mes }),
          user_id: quem.id,
          usuario: quem.nome,
          antes: valorDe(antes, a),
          depois: valorDe(depois, a),
        })),
      });
    }
    const erradas = mudar.filter((a) => valorDe(depois, a) !== cent(a.valor));
    if (falha || erradas.length) {
      this.log.error(
        `Metas ${ano}: ${gravadas.length} gravadas, ${erradas.length} diferentes do pedido. ${(falha as Error)?.message ?? ''}`,
      );
      throw new BadGatewayException(
        gravadas.length
          ? `O Sankhya gravou só parte das metas (${mudar.length - erradas.length} de ${mudar.length}). A tela já mostra o que ficou por lá.`
          : `O Sankhya não gravou as metas${falha ? `: ${(falha as Error).message}` : '.'}`,
      );
    }
    this.log.log(`Metas ${ano}: ${gravadas.length} alteradas por ${quem.nome}`);
    return this.montarAno(ano, depois);
  }

  private primeiroMesEditavel(ano: number): number {
    const [a, m] = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
    })
      .format(this.agora())
      .split('-')
      .map(Number);
    return ano > a ? 1 : ano < a ? 13 : m;
  }

  private montarAno(ano: number, linhas: LinhaLR[]): MetasAno {
    const por = new Map<number, (MetaMes & { n: number })[]>();
    for (const l of linhas) {
      const v = Number(l.CODVEND);
      const mes = mesDe(l);
      if (!Number.isInteger(v) || v <= 0 || !mes) continue;
      if (!por.has(v)) {
        por.set(v, Array.from({ length: 12 }, () => ({ valor: 0, percentual: 0, editavel: true, n: 0 })));
      }
      const m = (por.get(v) as (MetaMes & { n: number })[])[mes - 1];
      m.valor = cent(m.valor + num(l.PREVREC));
      m.percentual = cent(m.percentual + num(l.PERCENTUAL));
      m.editavel = ++m.n === 1;
    }
    return {
      ano,
      primeiro_mes_editavel: this.primeiroMesEditavel(ano),
      vendedores: [...por]
        .sort((a, b) => a[0] - b[0])
        .map(([codvend, meses]) => ({
          codvend,
          meses: meses.map(({ valor, percentual, editavel }) => ({ valor, percentual, editavel })),
        })),
    };
  }

  /**
   * Qual tabela esta empresa usa: a que tem meta com valor; no empate, a
   * nova. Falha passageira não decide nada: sobe o erro, para nunca gravar na
   * tabela errada.
   */
  private async entidade(): Promise<EntidadeMeta> {
    if (this.achada && this.achada.vence > this.agora()) return this.achada.entidade;
    let abre: EntidadeMeta | null = null;
    let comValor: EntidadeMeta | null = null;
    let erro: unknown;
    for (const e of ENTIDADES_META) {
      try {
        const l = await this.lr.primeiro({
          entidade: e,
          campos: CAMPOS,
          expressao: 'this.CODVEND > 0 AND this.PREVREC > 0',
          ordem: 'this.DTREF DESC',
        });
        abre ??= e;
        if (l) {
          comValor = e;
          break;
        }
      } catch (err) {
        if (!TABELA_NAO_SERVE.test((err as Error)?.message ?? '')) throw err;
        erro = err;
      }
    }
    const entidade = comValor ?? abre;
    if (!entidade) throw erro;
    this.achada = { entidade, vence: this.agora() + VALIDADE_ENTIDADE_MS };
    return entidade;
  }

  /** Linhas com DTREF de `inicio` até antes de `proximo` (AAAA-MM-DD). */
  private async linhas(
    entidade: EntidadeMeta,
    inicio: string,
    proximo: string,
    codvend?: number,
  ): Promise<LinhaLR[]> {
    const linhas: LinhaLR[] = [];
    for (let p = 0; p < MAX_PAGINAS; p++) {
      const r = await this.lr.pagina(
        {
          entidade,
          campos: camposDe(entidade),
          expressao:
            (codvend ? 'this.CODVEND = ? AND ' : '') +
            `this.DTREF >= TO_DATE(?, 'DD/MM/YYYY') AND this.DTREF < TO_DATE(?, 'DD/MM/YYYY')`,
          parametros: [
            ...(codvend ? [{ valor: codvend, tipo: 'I' as const }] : []),
            { valor: br(inicio), tipo: 'S' },
            { valor: br(proximo), tipo: 'S' },
          ],
          ordem: 'this.DTREF, this.CODVEND, this.CODMETA',
        },
        p,
      );
      linhas.push(...r.linhas);
      if (!r.temMais) return linhas;
    }
    // Total parcial faria o painel mostrar (e gravar por cima de) número errado.
    throw new BadGatewayException(`Metas demais no Sankhya desde ${inicio} (mais de ${MAX_PAGINAS * 50}).`);
  }

  /** Chave de uma linha nova, no formato das que a empresa já tem. */
  private async chaveNova(entidade: EntidadeMeta): Promise<Record<string, ValorDS>> {
    const modelo = await this.lr.primeiro({
      entidade,
      campos: CAMPOS,
      expressao: 'this.CODVEND > 0',
      ordem: 'this.DTREF DESC',
    });
    if (!modelo) {
      throw new BadRequestException(
        'O Sankhya ainda não tem nenhuma meta cadastrada. Crie a primeira por lá, na tela de Metas.',
      );
    }
    const chave: Record<string, ValorDS> = {};
    for (const [campo, v] of Object.entries(chaveDe(modelo))) {
      if (campo === 'CODMETA') chave[campo] = v;
      // Campo de texto vazio (CONTROLE, MARCA) fica com o padrão do ERP.
      else if (v !== ' ') chave[campo] = 0;
    }
    return chave;
  }
}

/** Todos os campos da chave primária; texto vazio é um espaço no Oracle. */
function chaveDe(l: LinhaLR): Record<string, ValorDS> {
  const { PREVREC: _valor, PERCENTUAL: _perc, ...chave } = l;
  return Object.fromEntries(
    Object.entries(chave).map(([c, v]) => [c, c === 'DTREF' ? String(v).slice(0, 10) : (v ?? ' ')]),
  );
}

/** Mês (1 a 12) da linha: DTREF vem como DD/MM/AAAA. */
const mesDe = (l: LinhaLR) => Number(String(l.DTREF ?? '').slice(3, 5));

/**
 * Registros a gravar num mês: os valores novos e, na TGMMET, o percentual de
 * todos refeito para somar 100. Mês que fica todo zerado mantém os percentuais
 * (o Sankhya os usa como modelo de divisão).
 */
function registrosDoMes(
  entidade: EntidadeMeta,
  periodo: PeriodoMes,
  linhas: LinhaLR[],
  novos: Map<number, number>,
  chaveNova: Record<string, ValorDS>,
) {
  const itens = linhas.map((l) => {
    const cod = Number(l.CODVEND);
    return { linha: l as LinhaLR | null, cod, valor: novos.get(cod) ?? num(l.PREVREC) };
  });
  const comLinha = new Set(itens.map((i) => i.cod));
  for (const [cod, valor] of novos) {
    if (!comLinha.has(cod) && valor > 0) itens.push({ linha: null, cod, valor });
  }
  const total = itens.reduce((s, i) => s + i.valor, 0);
  const percentuais = entidade === 'MetaAtual' && total > 0 ? dividir100(itens.map((i) => i.valor), total) : null;

  return itens.flatMap((i, n) => {
    const campos: Record<string, ValorDS> = {};
    if (!i.linha || novos.has(i.cod)) campos.PREVREC = cent(i.valor);
    if (percentuais && (!i.linha || percentuais[n] !== cent(num(i.linha.PERCENTUAL)))) {
      campos.PERCENTUAL = percentuais[n];
    }
    if (!Object.keys(campos).length) return [];
    if (i.linha) return [{ chave: chaveDe(i.linha), campos }];
    return [
      {
        chave: { ...chaveNova, DTREF: br(limitesMes(periodo).inicio), CODVEND: i.cod },
        campos: { ...campos, ANALITICO: 'S' },
        incluir: true,
      },
    ];
  });
}

/**
 * Percentuais com 2 casas que somam 100. A sobra do arredondamento vai no
 * maior, e ninguém com meta fica com 0% (o Sankhya apagaria a meta dele).
 */
export function dividir100(valores: number[], total: number): number[] {
  const p = valores.map((v) => (v > 0 ? Math.max(1, Math.round((v / total) * 10_000)) : 0));
  const maior = p.indexOf(Math.max(...p));
  p[maior] += 10_000 - p.reduce((s, x) => s + x, 0);
  return p.map((x) => x / 100);
}

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
