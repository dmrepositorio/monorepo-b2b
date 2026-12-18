import {
  FormulaNaoSuportada,
  Trecho,
  VariaveisFormula,
  analisarFormula,
  arred2,
  avaliarFormula,
  trechosPorValorNota,
} from './formula-frete';

/**
 * Cálculo do frete pelas "Tabelas para cálculo de frete" do Sankhya, como a
 * simulação de frete da Central de Vendas (SimulacaoFrete + queSimulacaoFrete.sql
 * do ERP 4.14). Funções puras: os dados vêm do FreteErpService.
 */

/** Linha de TGFRCF (entidade RotaCalculoFrete). Campos vazios viram 0/null. */
export type RotaFreteErp = {
  nucfr: number;
  codevento: number;
  descrevento: string | null;
  uforig: number;
  ufdest: number;
  codcidorig: number;
  codciddest: number;
  codparcorig: number;
  codparcdest: number;
  codregorig: number;
  codregdest: number;
  obrigatorio: boolean;
  distancia: number;
  via: string | null;
  formula: string | null;
  unidtempo: string | null;
  /** Null quando vazio: o ERP ordena VALOR DESC com vazio primeiro (Oracle). */
  valor: number | null;
  percentual: number;
  vlrmin: number;
  tempo: number;
};

/** Cidade de uma região da tabela (TGFCFC). */
/** Rota sem fórmula: ver {@link valorDaRota}. */
export type SemFormula = 'percentual' | 'valor';

export type CidadeRegiaoFrete = { nucfr: number; codreg: number; codcid: number };

export type Local = { codparc: number; codcid: number; coduf: number };
export type Nota = { vlrnota: number; peso?: number; m3?: number };

/** Índice nucfr:codreg → cidades da região. */
export function indiceRegioes(cidades: CidadeRegiaoFrete[]): Map<string, Set<number>> {
  const m = new Map<string, Set<number>>();
  for (const c of cidades) {
    const k = `${c.nucfr}:${c.codreg}`;
    const s = m.get(k) ?? new Set<number>();
    s.add(c.codcid);
    m.set(k, s);
  }
  return m;
}

const naRegiao = (regioes: Map<string, Set<number>>, nucfr: number, codreg: number, codcid: number) =>
  regioes.get(`${nucfr}:${codreg}`)?.has(codcid) ?? false;

/**
 * A rota serve para a origem e o destino? Mesmo filtro do ERP: cada campo
 * vale 0 (qualquer) ou o do local; região pela lista de cidades (TGFCFC).
 */
export function rotaAtende(
  r: RotaFreteErp,
  origem: Local,
  destino: Local,
  regioes: Map<string, Set<number>>,
): boolean {
  return (
    (r.codparcdest === 0 || r.codparcdest === destino.codparc) &&
    (r.ufdest === 0 || r.ufdest === destino.coduf) &&
    (r.codciddest === 0 || r.codciddest === destino.codcid) &&
    (r.codregdest === 0 || naRegiao(regioes, r.nucfr, r.codregdest, destino.codcid)) &&
    (r.codparcorig === 0 || r.codparcorig === origem.codparc) &&
    (r.uforig === 0 || r.uforig === origem.coduf) &&
    (r.codcidorig === 0 || r.codcidorig === origem.codcid) &&
    (r.codregorig === 0 || naRegiao(regioes, r.nucfr, r.codregorig, origem.codcid))
  );
}

/**
 * Ordem do ERP para escolher a rota de cada tabela e evento (fica a primeira):
 * `VALOR DESC` (vazio primeiro, como no Oracle), parceiro destino, cidade
 * destino, região destino que bate, `UFDEST` crescente; depois o mesmo para a
 * origem. Na prática: parceiro, cidade, região e UF, nesta ordem.
 */
export function compararRotas(a: RotaFreteErp, b: RotaFreteErp): number {
  const valor = (r: RotaFreteErp) => (r.valor == null ? Number.POSITIVE_INFINITY : r.valor);
  return (
    valor(b) - valor(a) ||
    b.codparcdest - a.codparcdest ||
    b.codciddest - a.codciddest ||
    Number(b.codregdest !== 0) - Number(a.codregdest !== 0) ||
    a.ufdest - b.ufdest ||
    b.codparcorig - a.codparcorig ||
    b.codcidorig - a.codcidorig ||
    Number(b.codregorig !== 0) - Number(a.codregorig !== 0) ||
    a.uforig - b.uforig
  );
}

/** Rota escolhida por evento de cada tabela (só as que atendem o local). */
export function rotasEscolhidas(
  rotas: RotaFreteErp[],
  origem: Local,
  destino: Local,
  regioes: Map<string, Set<number>>,
): Map<number, RotaFreteErp[]> {
  const porChave = new Map<string, RotaFreteErp>();
  for (const r of rotas) {
    if (!rotaAtende(r, origem, destino, regioes)) continue;
    const k = `${r.nucfr}:${r.codevento}`;
    const atual = porChave.get(k);
    if (!atual || compararRotas(r, atual) < 0) porChave.set(k, r);
  }
  const porTabela = new Map<number, RotaFreteErp[]>();
  for (const r of porChave.values()) {
    const l = porTabela.get(r.nucfr) ?? [];
    l.push(r);
    porTabela.set(r.nucfr, l);
  }
  return porTabela;
}

export const variaveisDaRota = (r: RotaFreteErp, nota: Nota): VariaveisFormula => ({
  VALOR: r.valor ?? 0,
  PERCENTUAL: r.percentual,
  VLRMIN: r.vlrmin,
  UNIDTEMPO: r.unidtempo,
  TEMPO: r.tempo,
  DISTANCIA: r.distancia,
  VLRNOTA: nota.vlrnota,
  PESO: nota.peso ?? 0,
  M3: nota.m3 ?? 0,
});

const fmt = (n: number) => String(arred2(n));

/**
 * Valor de uma rota para a nota, com a conta por extenso.
 * - Com fórmula: a fórmula, no avaliador próprio (o ERP não aplica o mínimo
 *   por fora; a fórmula decide).
 * - Sem fórmula, modo 'percentual' (padrão): Valor + Percentual × Valor da
 *   nota, nunca abaixo do mínimo. Modo 'valor': só o campo Valor, como o ERP
 *   (a fórmula padrão do ERP é "VALOR").
 * Fórmula não suportada lança {@link FormulaNaoSuportada}.
 */
export function valorDaRota(
  r: RotaFreteErp,
  nota: Nota,
  semFormula: SemFormula = 'percentual',
): { valor: number; conta: string } {
  if (r.formula?.trim()) {
    const valor = arred2(avaliarFormula(analisarFormula(r.formula), variaveisDaRota(r, nota)));
    return {
      valor,
      conta: `fórmula ${r.formula.trim()} com VLRNOTA=${fmt(nota.vlrnota)}, PERCENTUAL=${fmt(r.percentual)}, VLRMIN=${fmt(r.vlrmin)}, VALOR=${fmt(r.valor ?? 0)} = ${fmt(valor)}`,
    };
  }
  const fixo = r.valor ?? 0;
  if (semFormula === 'valor') {
    return { valor: arred2(fixo), conta: `sem fórmula, só o Valor (como o ERP) = ${fmt(fixo)}` };
  }
  const perc = (r.percentual / 100) * nota.vlrnota;
  const bruto = fixo + perc;
  const valor = arred2(Math.max(bruto, r.vlrmin));
  const partes = [
    fixo ? `valor ${fmt(fixo)}` : null,
    r.percentual ? `${fmt(r.percentual)}% de ${fmt(nota.vlrnota)} = ${fmt(perc)}` : null,
  ].filter(Boolean);
  const base = partes.length ? partes.join(' + ') : '0';
  return {
    valor,
    conta:
      bruto < r.vlrmin
        ? `${base}; abaixo do mínimo ${fmt(r.vlrmin)} → ${fmt(valor)}`
        : `${base} (mínimo ${fmt(r.vlrmin)}) → ${fmt(valor)}`,
  };
}

/** Trechos fixos do valor da nota para a carga offline (ver trechosPorValorNota). */
export function trechosDaRota(r: RotaFreteErp): Trecho[] {
  if (r.formula?.trim()) return trechosPorValorNota(r.formula, variaveisDaRota(r, { vlrnota: 0 }));
  const fixo = r.valor ?? 0;
  if (!r.percentual) return [{ de: 0, ate: null, valor: arred2(Math.max(fixo, r.vlrmin)) }];
  // Valor + p·nota ≤ mínimo até t: ali o frete é o mínimo; depois cresce com a nota.
  const t = arred2((r.vlrmin - fixo) / (r.percentual / 100));
  if (t <= 0) return [{ de: 0, ate: null, valor: null }];
  return [
    { de: 0, ate: t, valor: arred2(r.vlrmin) },
    { de: t, ate: null, valor: null },
  ];
}

export type FreteTabela = {
  nucfr: number;
  valor: number;
  rotas: { rota: RotaFreteErp; valor: number; conta: string }[];
};

export type AvisoFrete = { nucfr: number; formula: string | null; motivo: string };

/**
 * Frete de cada tabela para o local e a nota: soma dos eventos (o ERP soma o
 * valor de cada evento da tabela). Como no ERP, a tabela sai se o total for 0
 * ou se nenhum evento for "Obrigatório?". Rota com fórmula não suportada
 * tira a tabela e vira aviso.
 */
export function freteDasTabelas(
  escolhidas: Map<number, RotaFreteErp[]>,
  nota: Nota,
  avisos: AvisoFrete[] = [],
  semFormula: SemFormula = 'percentual',
): FreteTabela[] {
  const out: FreteTabela[] = [];
  for (const [nucfr, rotas] of escolhidas) {
    if (!rotas.some((r) => r.obrigatorio)) continue;
    try {
      const calc = [...rotas]
        .sort((a, b) => a.codevento - b.codevento)
        .map((rota) => ({ rota, ...valorDaRota(rota, nota, semFormula) }));
      const valor = arred2(calc.reduce((s, c) => s + c.valor, 0));
      if (valor <= 0) continue;
      out.push({ nucfr, valor, rotas: calc });
    } catch (e) {
      if (!(e instanceof FormulaNaoSuportada)) throw e;
      avisos.push({
        nucfr,
        formula: rotas.find((r) => r.formula)?.formula ?? null,
        motivo: e.message,
      });
    }
  }
  return out;
}

/**
 * Uma opção por transportadora: entre as tabelas dela (TGFCFP), a de menor
 * frete, como o "menores preços" do ERP. Em ordem de valor.
 */
export function menorPorTransportadora(
  tabelas: FreteTabela[],
  transportadoras: { nucfr: number; codparc: number }[],
): { codparc: number; tabela: FreteTabela }[] {
  const porNucfr = new Map(tabelas.map((t) => [t.nucfr, t]));
  const melhor = new Map<number, FreteTabela>();
  for (const { nucfr, codparc } of transportadoras) {
    const t = porNucfr.get(nucfr);
    if (!t) continue;
    const atual = melhor.get(codparc);
    if (!atual || t.valor < atual.valor || (t.valor === atual.valor && t.nucfr < atual.nucfr)) {
      melhor.set(codparc, t);
    }
  }
  return [...melhor.entries()]
    .map(([codparc, tabela]) => ({ codparc, tabela }))
    .sort((a, b) => a.tabela.valor - b.tabela.valor || a.codparc - b.codparc);
}

const UNIDADES: Record<string, [string, string]> = {
  DI: ['dia', 'dias'],
  HR: ['hora', 'horas'],
  MI: ['minuto', 'minutos'],
};

/** "1 dia", "72 horas"; null sem tempo. */
export function prazoTexto(tempo: number, unidtempo: string | null): string | null {
  if (!(tempo > 0)) return null;
  const u = UNIDADES[(unidtempo ?? '').trim().toUpperCase()];
  const n = String(tempo).replace('.', ',');
  if (!u) return n;
  return `${n} ${tempo === 1 ? u[0] : u[1]}`;
}
