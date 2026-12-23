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

/** Meta de um vendedor no mês. */
export type MetaErp = {
  codvend: number;
  valor: number;
  /** Falso = o ERP detalha a meta em mais de uma linha (produto, empresa...). */
  editavel: boolean;
};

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

  /** Metas do mês, uma por vendedor com linha no ERP (valor 0 = sem meta). */
  async ler(periodo: PeriodoMes, codvend?: number): Promise<MetaErp[]> {
    const linhas = await this.linhas(await this.entidade(), periodo, codvend);
    const soma = new Map<number, { valor: number; n: number }>();
    for (const l of linhas) {
      const v = Number(l.CODVEND);
      if (!Number.isInteger(v) || v <= 0) continue;
      const atual = soma.get(v) ?? { valor: 0, n: 0 };
      soma.set(v, { valor: atual.valor + num(l.PREVREC), n: atual.n + 1 });
    }
    return [...soma]
      .map(([v, m]) => ({ codvend: v, valor: cent(m.valor), editavel: m.n === 1 }))
      .sort((a, b) => a.codvend - b.codvend);
  }

  /**
   * Grava a meta do vendedor no mês. Zero tira a meta, sem apagar a linha do
   * ERP. Se o valor mudou no ERP desde que a tela leu (`anterior`), recusa com
   * 409 em vez de gravar por cima.
   */
  async gravar(
    codvend: number,
    periodo: PeriodoMes,
    p: { valor: number; anterior: number },
    quem: QuemGrava,
  ): Promise<MetaErp> {
    if (!this.ds.disponivel) {
      throw new BadRequestException('API Gateway do Sankhya não configurada.');
    }
    const valor = cent(p.valor);
    if (!Number.isFinite(valor) || valor < 0 || valor > META_MAXIMA) {
      throw new BadRequestException('Informe uma meta entre 0 e 999.999.999,99.');
    }
    const mes = formatarMes(periodo);
    const entidade = await this.entidade();
    const linhas = await this.linhas(entidade, periodo, codvend);
    if (linhas.length > 1) {
      throw new BadRequestException(
        'No Sankhya, esta meta está dividida em mais de uma linha. Altere por lá.',
      );
    }
    const atual = cent(num(linhas[0]?.PREVREC));
    if (atual !== cent(p.anterior)) {
      throw new ConflictException({
        message: `A meta mudou no Sankhya depois que a tela foi aberta. Agora é ${reais(atual)}. Confira e tente de novo.`,
        atual,
      });
    }
    if (atual === valor) return { codvend, valor, editavel: true };

    if (linhas[0]) {
      await this.ds.alterar(entidade, chaveDe(linhas[0]), { PREVREC: valor });
    } else {
      await this.ds.incluir(entidade, {
        ...(await this.chaveNova(entidade)),
        DTREF: br(limitesMes(periodo).inicio),
        CODVEND: codvend,
        ANALITICO: 'S',
        PREVREC: valor,
      });
    }

    const depois = await this.linhas(entidade, periodo, codvend);
    const gravado = cent(depois.reduce((s, l) => s + num(l.PREVREC), 0));
    await this.prisma.meta_log.create({
      data: { codvend, mes, user_id: quem.id, usuario: quem.nome, antes: atual, depois: gravado },
    });
    if (gravado !== valor || depois.length !== 1) {
      this.log.error(`Meta ${codvend}/${mes}: pedido ${valor}, no ERP ${gravado} em ${depois.length} linha(s)`);
      throw new BadGatewayException(
        `O Sankhya ficou com ${reais(gravado)}, diferente do enviado. Confira a meta por lá.`,
      );
    }
    this.log.log(`Meta ${codvend}/${mes}: ${atual} -> ${gravado} por ${quem.nome}`);
    return { codvend, valor: gravado, editavel: true };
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

  /** Linhas do mês (DTREF dentro dele). */
  private async linhas(
    entidade: EntidadeMeta,
    periodo: PeriodoMes,
    codvend?: number,
  ): Promise<LinhaLR[]> {
    const { inicio, proximo } = limitesMes(periodo);
    const linhas: LinhaLR[] = [];
    for (let p = 0; p < MAX_PAGINAS; p++) {
      const r = await this.lr.pagina(
        {
          entidade,
          campos: CAMPOS,
          expressao:
            (codvend ? 'this.CODVEND = ? AND ' : '') +
            `this.DTREF >= TO_DATE(?, 'DD/MM/YYYY') AND this.DTREF < TO_DATE(?, 'DD/MM/YYYY')`,
          parametros: [
            ...(codvend ? [{ valor: codvend, tipo: 'I' as const }] : []),
            { valor: br(inicio), tipo: 'S' },
            { valor: br(proximo), tipo: 'S' },
          ],
          ordem: 'this.CODVEND, this.CODMETA',
        },
        p,
      );
      linhas.push(...r.linhas);
      if (!r.temMais) return linhas;
    }
    this.log.warn(`${entidade}: mais de ${MAX_PAGINAS * 50} linhas em ${formatarMes(periodo)}; total parcial.`);
    return linhas;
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
  const { PREVREC: _valor, ...chave } = l;
  return Object.fromEntries(
    Object.entries(chave).map(([c, v]) => [c, c === 'DTREF' ? String(v).slice(0, 10) : (v ?? ' ')]),
  );
}

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
