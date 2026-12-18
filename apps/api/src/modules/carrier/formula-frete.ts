/**
 * Avaliador próprio das fórmulas das rotas de frete do Sankhya (TGFRCF.FORMULA).
 *
 * O ERP compila a fórmula em BeanShell (AvaliadorFormula + IFProcessor): põe
 * tudo em maiúsculas, troca `=` por `==`, `<>` por `!=`, AND/OR/NOT por
 * `&&`/`||`/`!` e reescreve `IF(cond, a, b)`. Aqui não há eval nem Function:
 * um analisador recursivo aceita só o que essas fórmulas usam —
 * números, + - * /, parênteses, comparações, AND/OR/NOT, `IF(cond, a, b)` e
 * as variáveis do evento (SimulacaoFrete.EventoCalculado):
 *
 * | Variável   | Tela ("Fórmulas disponíveis") |
 * |------------|-------------------------------|
 * | VALOR      | Valor                         |
 * | PERCENTUAL | Percentual                    |
 * | VLRMIN     | Valor Mínimo                  |
 * | UNIDTEMPO  | Unid. Tempo (texto: DI/HR/MI) |
 * | TEMPO      | Tempo                         |
 * | DISTANCIA  | Distância                     |
 * | VLRNOTA    | Valor da Nota                 |
 * | PESO       | Peso Bruto da Nota            |
 * | M3         | Metro Cúbico da Nota          |
 *
 * "Valor de Outro Evento" (`calcEvento(n)`) e qualquer outra função, variável
 * ou símbolo são recusados com {@link FormulaNaoSuportada}.
 */

export class FormulaNaoSuportada extends Error {
  constructor(motivo: string) {
    super(motivo);
    this.name = 'FormulaNaoSuportada';
  }
}

export const VARIAVEIS_FORMULA = [
  'VALOR',
  'PERCENTUAL',
  'VLRMIN',
  'UNIDTEMPO',
  'TEMPO',
  'DISTANCIA',
  'VLRNOTA',
  'PESO',
  'M3',
] as const;
export type VariavelFormula = (typeof VARIAVEIS_FORMULA)[number];
export type VariaveisFormula = Partial<Record<VariavelFormula, number | string | null>>;

const VARIAVEIS = new Set<string>(VARIAVEIS_FORMULA);
const MAX_TAMANHO = 1000;
const MAX_PROFUNDIDADE = 40;

type Token =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string };

export type No =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'var'; nome: VariavelFormula }
  | { k: 'un'; op: '-' | '+' | '!'; a: No }
  | { k: 'bin'; op: string; a: No; b: No }
  | { k: 'if'; c: No; a: No; b: No };

const OPERADORES = ['<=', '>=', '<>', '!=', '==', '&&', '||', '<', '>', '=', '+', '-', '*', '/', '(', ')', ',', '!'];

function tokens(fonte: string): Token[] {
  const s = fonte.toUpperCase();
  const out: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }
    if ((c >= '0' && c <= '9') || (c === '.' && s[i + 1] >= '0' && s[i + 1] <= '9')) {
      const m = /^(\d+(\.\d*)?|\.\d+)/.exec(s.slice(i))!;
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if ((c >= 'A' && c <= 'Z') || c === '_') {
      const m = /^[A-Z_][A-Z0-9_]*/.exec(s.slice(i))!;
      const v = m[0];
      if (v === 'AND') out.push({ t: 'op', v: '&&' });
      else if (v === 'OR') out.push({ t: 'op', v: '||' });
      else if (v === 'NOT') out.push({ t: 'op', v: '!' });
      else out.push({ t: 'id', v });
      i += v.length;
      continue;
    }
    if (c === "'" || c === '"') {
      const fim = s.indexOf(c, i + 1);
      if (fim < 0) throw new FormulaNaoSuportada('texto sem aspas de fechamento');
      const v = s.slice(i + 1, fim);
      if (!/^[A-Z0-9 ]*$/.test(v)) throw new FormulaNaoSuportada(`texto não suportado: ${v}`);
      out.push({ t: 'str', v });
      i = fim + 1;
      continue;
    }
    const op = OPERADORES.find((o) => s.startsWith(o, i));
    if (!op) throw new FormulaNaoSuportada(`símbolo não suportado: ${c}`);
    out.push({ t: 'op', v: op === '=' ? '==' : op === '<>' ? '!=' : op });
    i += op.length;
  }
  return out;
}

/** Converte a fórmula em árvore; recusa o que não for da gramática acima. */
export function analisarFormula(fonte: string): No {
  if (typeof fonte !== 'string' || !fonte.trim()) throw new FormulaNaoSuportada('fórmula vazia');
  if (fonte.length > MAX_TAMANHO) throw new FormulaNaoSuportada('fórmula longa demais');
  const tk = tokens(fonte);
  let p = 0;
  let prof = 0;

  const olha = () => tk[p];
  const ehOp = (v: string) => tk[p]?.t === 'op' && tk[p].v === v;
  const espera = (v: string) => {
    if (!ehOp(v)) throw new FormulaNaoSuportada(`esperava "${v}"`);
    p++;
  };
  const desce = () => {
    if (++prof > MAX_PROFUNDIDADE) throw new FormulaNaoSuportada('fórmula aninhada demais');
  };

  // ou → e → comparação → soma → produto → unário → primário
  const ou = (): No => {
    let a = e();
    while (ehOp('||')) {
      p++;
      a = { k: 'bin', op: '||', a, b: e() };
    }
    return a;
  };
  const e = (): No => {
    let a = comparacao();
    while (ehOp('&&')) {
      p++;
      a = { k: 'bin', op: '&&', a, b: comparacao() };
    }
    return a;
  };
  const comparacao = (): No => {
    let a = soma();
    while (['<', '<=', '>', '>=', '==', '!='].some(ehOp)) {
      const op = tk[p++].v as string;
      a = { k: 'bin', op, a, b: soma() };
    }
    return a;
  };
  const soma = (): No => {
    let a = produto();
    while (ehOp('+') || ehOp('-')) {
      const op = tk[p++].v as string;
      a = { k: 'bin', op, a, b: produto() };
    }
    return a;
  };
  const produto = (): No => {
    let a = unario();
    while (ehOp('*') || ehOp('/')) {
      const op = tk[p++].v as string;
      a = { k: 'bin', op, a, b: unario() };
    }
    return a;
  };
  const unario = (): No => {
    if (ehOp('-') || ehOp('+') || ehOp('!')) {
      const op = tk[p++].v as '-' | '+' | '!';
      desce();
      const a = unario();
      prof--;
      return { k: 'un', op, a };
    }
    return primario();
  };
  const primario = (): No => {
    const t = olha();
    if (!t) throw new FormulaNaoSuportada('fórmula incompleta');
    if (t.t === 'num') {
      p++;
      return { k: 'num', v: t.v };
    }
    if (t.t === 'str') {
      p++;
      return { k: 'str', v: t.v };
    }
    if (t.t === 'op' && t.v === '(') {
      p++;
      desce();
      const a = ou();
      prof--;
      espera(')');
      return a;
    }
    if (t.t === 'id') {
      p++;
      if (ehOp('(')) {
        if (t.v !== 'IF') throw new FormulaNaoSuportada(`função não suportada: ${t.v}`);
        p++;
        desce();
        const c = ou();
        espera(',');
        const a = ou();
        espera(',');
        const b = ou();
        espera(')');
        prof--;
        return { k: 'if', c, a, b };
      }
      if (!VARIAVEIS.has(t.v)) throw new FormulaNaoSuportada(`variável não suportada: ${t.v}`);
      return { k: 'var', nome: t.v as VariavelFormula };
    }
    throw new FormulaNaoSuportada(`símbolo inesperado: ${t.v}`);
  };

  const raiz = ou();
  if (p !== tk.length) throw new FormulaNaoSuportada(`sobrou "${tk[p].v}" na fórmula`);
  return raiz;
}

type Valor = number | string | boolean;

function avaliarNo(n: No, vars: VariaveisFormula): Valor {
  switch (n.k) {
    case 'num':
    case 'str':
      return n.v;
    case 'var': {
      const v = vars[n.nome];
      if (n.nome === 'UNIDTEMPO') return typeof v === 'string' ? v.toUpperCase() : '';
      // O ERP lê os campos com getDouble: vazio vale 0.
      const x = Number(v ?? 0);
      return Number.isFinite(x) ? x : 0;
    }
    case 'un': {
      const a = avaliarNo(n.a, vars);
      if (n.op === '!') return !booleano(a);
      return n.op === '-' ? -numeroDe(a) : numeroDe(a);
    }
    case 'if':
      return booleano(avaliarNo(n.c, vars)) ? avaliarNo(n.a, vars) : avaliarNo(n.b, vars);
    case 'bin': {
      if (n.op === '&&') return booleano(avaliarNo(n.a, vars)) && booleano(avaliarNo(n.b, vars));
      if (n.op === '||') return booleano(avaliarNo(n.a, vars)) || booleano(avaliarNo(n.b, vars));
      const a = avaliarNo(n.a, vars);
      const b = avaliarNo(n.b, vars);
      if (n.op === '==' || n.op === '!=') {
        if (typeof a !== typeof b) throw new FormulaNaoSuportada('comparação entre tipos diferentes');
        return n.op === '==' ? a === b : a !== b;
      }
      const x = numeroDe(a);
      const y = numeroDe(b);
      switch (n.op) {
        case '+':
          return x + y;
        case '-':
          return x - y;
        case '*':
          return x * y;
        case '/':
          if (y === 0) throw new FormulaNaoSuportada('divisão por zero');
          return x / y;
        case '<':
          return x < y;
        case '<=':
          return x <= y;
        case '>':
          return x > y;
        case '>=':
          return x >= y;
      }
      throw new FormulaNaoSuportada(`operador não suportado: ${n.op}`);
    }
  }
}

function numeroDe(v: Valor): number {
  if (typeof v !== 'number') throw new FormulaNaoSuportada('conta com valor que não é número');
  return v;
}
function booleano(v: Valor): boolean {
  if (typeof v !== 'boolean') throw new FormulaNaoSuportada('condição que não é verdadeiro/falso');
  return v;
}

/** Resultado numérico da fórmula; recusa resultado que não seja número finito. */
export function avaliarFormula(fonte: string | No, vars: VariaveisFormula): number {
  const no = typeof fonte === 'string' ? analisarFormula(fonte) : fonte;
  const r = avaliarNo(no, vars);
  if (typeof r !== 'number' || !Number.isFinite(r)) {
    throw new FormulaNaoSuportada('a fórmula não resultou em número');
  }
  return r;
}

/** A árvore usa a variável? */
export function usaVariavel(n: No, nome: VariavelFormula): boolean {
  switch (n.k) {
    case 'var':
      return n.nome === nome;
    case 'un':
      return usaVariavel(n.a, nome);
    case 'bin':
      return usaVariavel(n.a, nome) || usaVariavel(n.b, nome);
    case 'if':
      return usaVariavel(n.c, nome) || usaVariavel(n.a, nome) || usaVariavel(n.b, nome);
    default:
      return false;
  }
}

/** Trecho do valor da nota: `ate` null = sem teto; `valor` null = não é fixo ali. */
export type Trecho = { de: number; ate: number | null; valor: number | null };

const COMPARA = new Set(['<', '<=', '>', '>=']);

/**
 * Trechos do valor da nota (VLRNOTA ≥ 0) em que a fórmula dá valor fixo,
 * para a carga offline. Resolve `IF` cuja condição compara uma expressão
 * linear de VLRNOTA (ex.: `VLRNOTA <= 200`, `VLRNOTA * (PERCENTUAL/100) <
 * VLRMIN`); o que depende de VLRNOTA de outro jeito fica com `valor: null`.
 */
export function trechosPorValorNota(fonte: string | No, vars: VariaveisFormula): Trecho[] {
  const no = typeof fonte === 'string' ? analisarFormula(fonte) : fonte;
  return juntar(trechos(no, vars, 0, null));
}

function trechos(n: No, vars: VariaveisFormula, de: number, ate: number | null): Trecho[] {
  if (!usaVariavel(n, 'VLRNOTA')) {
    return [{ de, ate, valor: avaliarFormula(n, vars) }];
  }
  if (n.k === 'if') {
    if (!usaVariavel(n.c, 'VLRNOTA')) {
      return trechos(booleano(avaliarNo(n.c, vars)) ? n.a : n.b, vars, de, ate);
    }
    const corte = n.c.k === 'bin' && COMPARA.has(n.c.op) ? limiteLinear(n.c, vars) : null;
    if (corte) {
      const { t, verdadeiroAbaixo } = corte;
      const abaixo = verdadeiroAbaixo ? n.a : n.b;
      const acima = verdadeiroAbaixo ? n.b : n.a;
      if (t <= de) return trechos(acima, vars, de, ate);
      if (ate != null && t >= ate) return trechos(abaixo, vars, de, ate);
      return [...trechos(abaixo, vars, de, t), ...trechos(acima, vars, t, ate)];
    }
  }
  return [{ de, ate, valor: null }];
}

/**
 * Para `L op R` com L − R = a·VLRNOTA + b (a ≠ 0): o ponto t em que a
 * condição muda e se ela vale abaixo de t. `null` se não for linear.
 */
function limiteLinear(
  c: Extract<No, { k: 'bin' }>,
  vars: VariaveisFormula,
): { t: number; verdadeiroAbaixo: boolean } | null {
  const d = (v: number) => {
    const ctx = { ...vars, VLRNOTA: v };
    return numeroDe(avaliarNo(c.a, ctx)) - numeroDe(avaliarNo(c.b, ctx));
  };
  let d0: number, d1: number, dg: number;
  try {
    d0 = d(0);
    d1 = d(1);
    dg = d(1_000_000);
  } catch {
    return null;
  }
  const a = d1 - d0;
  if (!Number.isFinite(a) || a === 0) return null;
  if (Math.abs(dg - (d0 + 1_000_000 * a)) > 1e-6 * Math.max(1, Math.abs(dg))) return null;
  const t = -d0 / a;
  // L − R < 0 (ou ≤ 0) vale abaixo de t quando a > 0.
  const menor = c.op === '<' || c.op === '<=';
  return { t: arred2(t), verdadeiroAbaixo: menor === a > 0 };
}

function juntar(lista: Trecho[]): Trecho[] {
  const out: Trecho[] = [];
  for (const t of lista) {
    if (t.ate != null && t.ate <= t.de) continue;
    const ult = out[out.length - 1];
    if (ult && ult.valor === t.valor) ult.ate = t.ate;
    else out.push({ ...t });
  }
  return out;
}

export const arred2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
