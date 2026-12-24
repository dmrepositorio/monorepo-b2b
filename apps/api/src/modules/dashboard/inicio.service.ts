import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  type ConsultaLR,
  type LinhaLR,
  LoadRecordsService,
} from '../erp-gateway/load-records.service';
import { somarDias } from './painel-erp.service';

/** Período fechado, em AAAA-MM-DD. */
export type Periodo = { de: string; ate: string };

export type TotalVendas = {
  /** Vendas menos devoluções. */
  valor: number;
  notas: number;
  devolucoes: number;
  /** Valor médio das notas de venda, sem descontar devoluções. */
  ticket: number;
};
export type TotalPedidos = { quantidade: number; valor: number; a_confirmar: number };
type Totais = { vendas: TotalVendas; pedidos: { b2b: TotalPedidos; todos: TotalPedidos } };

export type ItemRanking = { codigo: number; nome: string; valor: number; quantidade: number };

export type Aviso = {
  tipo: 'acesso_indevido' | 'sincronizacao' | 'sem_peso' | 'gateway';
  quantidade: number;
  detalhe: string | null;
};

/** Três meses: um ano leva mais de um minuto de leituras no Sankhya. */
const DIAS_MAX = 92;
/** Teto de linhas por leitura; acima disso recusa, para nunca mostrar total parcial. */
const LINHAS_MAX = 20_000;
const VALIDADE_MS = 5 * 60_000;
const TOP_N = 10;

const cent = (v: number) => Math.round(v * 100) / 100;
const num = (v: string | null | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const br = (iso: string) => iso.split('-').reverse().join('/');
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const ehData = (v: unknown): v is string =>
  typeof v === 'string' && ISO.test(v) && !Number.isNaN(Date.parse(v)) && somarDias(v, 0) === v;

const fimDoMes = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();

/** Data somada de meses; o dia 31 vira o último do mês mais curto. */
function somarMeses(iso: string, n: number): string {
  const [a, m, d] = iso.split('-').map(Number);
  const base = new Date(Date.UTC(a, m - 1 + n, 1));
  const ano = base.getUTCFullYear();
  const mes = base.getUTCMonth() + 1;
  const dia = Math.min(d, fimDoMes(ano, mes));
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/**
 * Com o que comparar. Período que começa no dia 1º compara com os mesmos dias
 * dos meses anteriores (1 a 24 de dezembro com 1 a 24 de novembro; mês inteiro
 * com mês inteiro). Os demais, com os dias logo antes, na mesma quantidade.
 */
export function periodoAnterior({ de, ate }: Periodo): Periodo {
  if (de.endsWith('-01')) {
    const [a1, m1] = de.split('-').map(Number);
    const [a2, m2, d2] = ate.split('-').map(Number);
    const meses = (a2 - a1) * 12 + (m2 - m1) + 1;
    return {
      de: somarMeses(de, -meses),
      ate: d2 === fimDoMes(a2, m2) ? somarDias(de, -1) : somarMeses(ate, -meses),
    };
  }
  const dias = (Date.parse(ate) - Date.parse(de)) / 86_400_000 + 1;
  return { de: somarDias(de, -dias), ate: somarDias(de, -1) };
}

export function periodoValido(de: unknown, ate: unknown): Periodo {
  if (!ehData(de) || !ehData(ate)) throw new BadRequestException('Informe as datas do período.');
  if (de > ate) throw new BadRequestException('A data inicial é depois da final.');
  if ((Date.parse(ate) - Date.parse(de)) / 86_400_000 >= DIAS_MAX) {
    throw new BadRequestException('Escolha um período de até 3 meses.');
  }
  return { de, ate };
}

/**
 * O que conta como venda ou pedido: a nota cujo tipo de operação mexe no
 * financeiro (TGFTOP.ATUALFIN diferente de 0). Só o TIPMOV não serve: remessa
 * para demonstração, comodato e conserto também é 'V', e orçamento também é 'P'.
 */
const NO_PERIODO = (t: string) =>
  `${t}.DTNEG >= TO_DATE(?, 'DD/MM/YYYY') AND ${t}.DTNEG < TO_DATE(?, 'DD/MM/YYYY')`;

/** Números do Início do painel: contas do B2B e movimento da empresa no Sankhya. */
@Injectable()
export class InicioService {
  private readonly cache = new Map<string, { vence: number; valor: Promise<unknown> }>();
  agora = () => Date.now();

  constructor(
    private readonly prisma: PrismaService,
    private readonly lr: LoadRecordsService,
  ) {}

  /** Contas e avisos: só o banco do B2B, responde na hora. */
  async geral() {
    const [perfis, vendedores, vinculos, semPeso, sincs] = await Promise.all([
      this.prisma.users.groupBy({ by: ['role', 'released'], _count: { _all: true } }),
      this.prisma.erp_vendedores.findMany({
        select: { codvend: true, nome: true, ativo: true, removido_no_erp: true, erro_leitura: true },
      }),
      this.prisma.user_integrations.findMany({
        where: { type: 'vendor', seller_code: { not: null }, users: { released: true } },
        select: { seller_code: true },
      }),
      this.prisma.erp_produtos.count({ where: { OR: [{ pesobruto: null }, { pesobruto: { lte: 0 } }] } }),
      this.prisma.settings.findMany({
        where: { chave: { in: ['gw_vendedores_ultima', 'gw_produtos_ultima', 'gw_estoque_ultima'] } },
        select: { chave: true, valor: true },
      }),
    ]);
    const contar = (f: (p: (typeof perfis)[number]) => boolean) =>
      perfis.filter(f).reduce((s, p) => s + p._count._all, 0);
    const comAcesso = new Set(vinculos.map((v) => v.seller_code));
    const noErp = vendedores.filter((v) => v.ativo && !v.removido_no_erp);
    const indevidos = vendedores.filter(
      (v) => comAcesso.has(v.codvend) && !v.erro_leitura && (v.removido_no_erp || !v.ativo),
    );

    const avisos: Aviso[] = [];
    if (!this.lr.disponivel) avisos.push({ tipo: 'gateway', quantidade: 1, detalhe: null });
    if (indevidos.length) {
      avisos.push({
        tipo: 'acesso_indevido',
        quantidade: indevidos.length,
        detalhe: indevidos.length === 1 ? indevidos[0].nome : null,
      });
    }
    const falhas = sincs.filter((s) => erroDaSincronizacao(s.valor));
    if (falhas.length) {
      const nomes: Record<string, string> = {
        gw_vendedores_ultima: 'vendedores',
        gw_produtos_ultima: 'produtos',
        gw_estoque_ultima: 'estoque',
      };
      avisos.push({
        tipo: 'sincronizacao',
        quantidade: falhas.length,
        detalhe: falhas.map((f) => nomes[f.chave]).join(', '),
      });
    }
    if (semPeso) avisos.push({ tipo: 'sem_peso', quantidade: semPeso, detalhe: null });

    return {
      usuarios: {
        total: contar(() => true),
        ativos: contar((p) => p.released),
        empresas: contar((p) => p.role === 'empresa'),
      },
      vendedores: {
        ativos: noErp.length,
        total: vendedores.length,
        com_acesso: noErp.filter((v) => comAcesso.has(v.codvend)).length,
      },
      avisos,
    };
  }

  /** Vendas, pedidos e ranking de vendedores, com o período anterior ao lado. */
  async vendas(periodo: Periodo) {
    this.exigirGateway();
    const anterior = periodoAnterior(periodo);
    const [atual, antes, b2b, nomes] = await Promise.all([
      this.notas(periodo),
      this.notas(anterior),
      this.prisma.order_submissions.findMany({
        where: { nunota: { not: null } },
        select: { nunota: true },
      }),
      this.prisma.erp_vendedores.findMany({ select: { codvend: true, nome: true } }),
    ]);
    const doB2b = new Set(b2b.map((p) => p.nunota as number));
    const nomePor = new Map(nomes.map((v) => [v.codvend, v.nome]));

    const porVendedor = new Map<number, ItemRanking>();
    for (const l of atual.linhas) {
      if (l.TIPMOV === 'P' || !geraFinanceiro(l)) continue;
      const codigo = num(l.CODVEND);
      const r = porVendedor.get(codigo) ?? {
        codigo,
        nome: codigo ? (nomePor.get(codigo) ?? `Vendedor ${codigo}`) : 'Sem vendedor na nota',
        valor: 0,
        quantidade: 0,
      };
      const venda = l.TIPMOV === 'V';
      r.valor = cent(r.valor + (venda ? 1 : -1) * num(l.VLRNOTA));
      if (venda) r.quantidade++;
      porVendedor.set(codigo, r);
    }

    return {
      periodo,
      anterior,
      atual: totalizar(atual.linhas, doB2b),
      antes: totalizar(antes.linhas, doB2b),
      ranking_vendedores: maiores([...porVendedor.values()]),
      lido_em: new Date(Math.min(atual.lidoEm, antes.lidoEm)).toISOString(),
    };
  }

  /** Produtos e serviços mais vendidos: itens das notas, menos os devolvidos. */
  async produtos(periodo: Periodo) {
    this.exigirGateway();
    const { linhas, lidoEm } = await this.ler(`itens:${periodo.de}:${periodo.ate}`, {
      entidade: 'ItemNota',
      campos: 'NUNOTA,SEQUENCIA,CODPROD,QTDNEG,VLRTOT,VLRDESC,USOPROD',
      ligadas: { Produto: 'DESCRPROD', CabecalhoNota: 'TIPMOV' },
      expressao:
        'this.NUNOTA IN (SELECT CAB.NUNOTA FROM TGFCAB CAB' +
        ' INNER JOIN TGFTOP TPO ON TPO.CODTIPOPER = CAB.CODTIPOPER AND TPO.DHALTER = CAB.DHTIPOPER' +
        ` WHERE ${NO_PERIODO('CAB')} AND CAB.TIPMOV IN ('V', 'D') AND CAB.STATUSNOTA = 'L'` +
        ' AND TPO.ATUALFIN <> 0)',
      parametros: datas(periodo),
      ordem: 'this.NUNOTA, this.SEQUENCIA',
    });
    const produtos = new Map<number, ItemRanking>();
    const servicos = new Map<number, ItemRanking>();
    for (const l of linhas) {
      const codigo = num(l.CODPROD);
      const mapa = l.USOPROD === 'S' ? servicos : produtos;
      const sinal = l.CabecalhoNota_TIPMOV === 'D' ? -1 : 1;
      const r = mapa.get(codigo) ?? {
        codigo,
        nome: l.Produto_DESCRPROD ?? `Produto ${codigo}`,
        valor: 0,
        quantidade: 0,
      };
      r.valor = cent(r.valor + sinal * (num(l.VLRTOT) - num(l.VLRDESC)));
      r.quantidade = Math.round((r.quantidade + sinal * num(l.QTDNEG)) * 1000) / 1000;
      mapa.set(codigo, r);
    }
    return {
      periodo,
      produtos: maiores([...produtos.values()]),
      servicos: maiores([...servicos.values()]),
      lido_em: new Date(lidoEm).toISOString(),
    };
  }

  private notas(p: Periodo) {
    return this.ler(`notas:${p.de}:${p.ate}`, {
      entidade: 'CabecalhoNota',
      campos: 'NUNOTA,TIPMOV,STATUSNOTA,VLRNOTA,CODVEND',
      ligadas: { TipoOperacao: 'ATUALFIN' },
      expressao:
        `${NO_PERIODO('this')} AND ` +
        `(this.TIPMOV = 'P' OR (this.TIPMOV IN ('V', 'D') AND this.STATUSNOTA = 'L'))`,
      parametros: datas(p),
      ordem: 'this.NUNOTA',
    });
  }

  private exigirGateway() {
    if (!this.lr.disponivel) {
      throw new BadRequestException('API Gateway do Sankhya não configurada.');
    }
  }

  /** Leitura guardada por 5 minutos e compartilhada; erro não fica guardado. */
  private ler(chave: string, c: ConsultaLR): Promise<{ linhas: LinhaLR[]; lidoEm: number }> {
    const agora = this.agora();
    for (const [k, v] of this.cache) if (v.vence <= agora) this.cache.delete(k);
    const guardado = this.cache.get(chave);
    if (guardado) return guardado.valor as Promise<{ linhas: LinhaLR[]; lidoEm: number }>;
    const valor = this.lr.faixa({ ...c, fundo: true }, 0, LINHAS_MAX).then((r) => {
      if (r.temMais) {
        throw new BadRequestException('Movimento demais nesse período. Escolha um período menor.');
      }
      return { linhas: r.linhas, lidoEm: this.agora() };
    });
    this.cache.set(chave, { vence: agora + VALIDADE_MS, valor });
    valor.catch(() => {
      if (this.cache.get(chave)?.valor === valor) this.cache.delete(chave);
    });
    return valor;
  }
}

const datas = (p: Periodo) => [
  { valor: br(p.de), tipo: 'S' as const },
  { valor: br(somarDias(p.ate, 1)), tipo: 'S' as const },
];

const geraFinanceiro = (l: LinhaLR) => num(l.TipoOperacao_ATUALFIN) !== 0;

function totalizar(linhas: LinhaLR[], doB2b: Set<number>): Totais {
  const vendas: TotalVendas = { valor: 0, notas: 0, devolucoes: 0, ticket: 0 };
  const zero = (): TotalPedidos => ({ quantidade: 0, valor: 0, a_confirmar: 0 });
  const pedidos = { b2b: zero(), todos: zero() };
  let bruto = 0;
  for (const l of linhas) {
    const valor = num(l.VLRNOTA);
    if (l.TIPMOV === 'P') {
      const b2b = doB2b.has(num(l.NUNOTA));
      // Pedido do B2B conta sempre: a empresa escolheu o tipo de operação dele.
      const alvos = [...(b2b ? [pedidos.b2b] : []), ...(b2b || geraFinanceiro(l) ? [pedidos.todos] : [])];
      for (const t of alvos) {
        t.quantidade++;
        t.valor = cent(t.valor + valor);
        if (l.STATUSNOTA === 'A') t.a_confirmar++;
      }
    } else if (geraFinanceiro(l)) {
      if (l.TIPMOV === 'V') {
        bruto += valor;
        vendas.notas++;
      } else {
        vendas.devolucoes = cent(vendas.devolucoes + valor);
      }
    }
  }
  vendas.valor = cent(bruto - vendas.devolucoes);
  vendas.ticket = vendas.notas ? cent(bruto / vendas.notas) : 0;
  return { vendas, pedidos };
}

const maiores = (l: ItemRanking[]) =>
  l
    .filter((i) => i.valor > 0)
    .sort((a, b) => b.valor - a.valor || a.codigo - b.codigo)
    .slice(0, TOP_N);

function erroDaSincronizacao(valor: string | null): boolean {
  try {
    return !!JSON.parse(valor ?? 'null')?.erro;
  } catch {
    return false;
  }
}
