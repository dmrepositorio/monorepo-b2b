import {
  FormulaNaoSuportada,
  analisarFormula,
  avaliarFormula,
  trechosPorValorNota,
} from './formula-frete';

const SOCIAL = 'IF(VLRNOTA * (PERCENTUAL/100) < VLRMIN , VLRMIN , VLRNOTA * (PERCENTUAL/100))';

describe('avaliarFormula', () => {
  it('exemplo do manual: IF(VLRNOTA<=200 , 28.87 , 32)', () => {
    expect(avaliarFormula('IF(VLRNOTA<=200 , 28.87 , 32)', { VLRNOTA: 150 })).toBe(28.87);
    expect(avaliarFormula('IF(VLRNOTA<=200 , 28.87 , 32)', { VLRNOTA: 200 })).toBe(28.87);
    expect(avaliarFormula('IF(VLRNOTA<=200 , 28.87 , 32)', { VLRNOTA: 200.01 })).toBe(32);
  });

  it('fórmula real da Social: percentual com mínimo', () => {
    const v = { PERCENTUAL: 1.4, VLRMIN: 20 };
    expect(avaliarFormula(SOCIAL, { ...v, VLRNOTA: 1000 })).toBeCloseTo(20);
    expect(avaliarFormula(SOCIAL, { ...v, VLRNOTA: 5000 })).toBeCloseTo(70);
  });

  it('precedência, parênteses, unário, minúsculas e variáveis vazias valendo 0', () => {
    expect(avaliarFormula('2 + 3 * 4', {})).toBe(14);
    expect(avaliarFormula('(2 + 3) * 4', {})).toBe(20);
    expect(avaliarFormula('-valor + 10', { VALOR: 4 })).toBe(6);
    expect(avaliarFormula('VALOR + PESO * 2 + M3 + DISTANCIA + TEMPO', { VALOR: null })).toBe(0);
    expect(avaliarFormula('.5 * 4', {})).toBe(2);
  });

  it('comparações, AND/OR/NOT, = e <> como no ERP', () => {
    const f = 'IF(VLRNOTA > 100 AND NOT (PESO >= 50) OR VLRNOTA = 7, 1, IF(VLRNOTA <> 3, 2, 3))';
    expect(avaliarFormula(f, { VLRNOTA: 150, PESO: 10 })).toBe(1);
    expect(avaliarFormula(f, { VLRNOTA: 150, PESO: 60 })).toBe(2);
    expect(avaliarFormula(f, { VLRNOTA: 7, PESO: 60 })).toBe(1);
    expect(avaliarFormula(f, { VLRNOTA: 3 })).toBe(3);
    expect(avaliarFormula('IF(UNIDTEMPO = "HR", TEMPO / 24, TEMPO)', { UNIDTEMPO: 'HR', TEMPO: 48 })).toBe(2);
  });

  it.each([
    ['VLRNOTA/100*PERCENTUAL=FRETE<FRTMIN=FRTMIN<PERCENTUAL=FRTPERCENTUAL', /variável não suportada: FRETE/],
    ['calcEvento(2) + 1', /função não suportada: CALCEVENTO/],
    ['process.exit(1)', /símbolo não suportado: \./],
    ['constructor.constructor("return 1")()', /função não suportada|não suportad/],
    ['VALOR; 1', /símbolo não suportado: ;/],
    ['__proto__', /variável não suportada/],
    ['VALOR[0]', /símbolo não suportado/],
    ['`1`', /símbolo não suportado/],
    ['1 +', /incompleta/],
    ['(1 + 2', /esperava/],
    ['1 2', /sobrou/],
    ['VALOR / 0', /divisão por zero/],
    ['VLRNOTA > 1', /não resultou em número/],
    ['IF(1, 2, 3)', /verdadeiro\/falso/],
    ['1 + (2 > 1)', /não é número/],
    ['', /vazia/],
    ['IF(UNIDTEMPO = "<script>", 1, 2)', /texto não suportado/],
  ])('recusa %s', (formula, erro) => {
    expect(() => avaliarFormula(formula, { VALOR: 1, VLRNOTA: 10 })).toThrow(FormulaNaoSuportada);
    expect(() => avaliarFormula(formula, { VALOR: 1, VLRNOTA: 10 })).toThrow(erro);
  });

  it('recusa fórmula gigante ou aninhada demais', () => {
    expect(() => analisarFormula('1+'.repeat(600) + '1')).toThrow(/longa demais/);
    expect(() => analisarFormula('('.repeat(100) + '1' + ')'.repeat(100))).toThrow(/aninhada demais/);
  });
});

describe('trechosPorValorNota', () => {
  it('IF simples por VLRNOTA vira duas faixas fixas', () => {
    expect(trechosPorValorNota('IF(VLRNOTA<=200 , 28.87 , 32)', {})).toEqual([
      { de: 0, ate: 200, valor: 28.87 },
      { de: 200, ate: null, valor: 32 },
    ]);
  });

  it('IF invertido (VLRNOTA > x) e aninhado', () => {
    expect(trechosPorValorNota('IF(VLRNOTA > 500, 0, IF(VLRNOTA >= 100, 10, 20))', {})).toEqual([
      { de: 0, ate: 100, valor: 20 },
      { de: 100, ate: 500, valor: 10 },
      { de: 500, ate: null, valor: 0 },
    ]);
  });

  it('fórmula da Social: mínimo fixo até o ponto em que o percentual passa dele', () => {
    expect(trechosPorValorNota(SOCIAL, { PERCENTUAL: 1.4, VLRMIN: 20 })).toEqual([
      { de: 0, ate: 1428.57, valor: 20 },
      { de: 1428.57, ate: null, valor: null },
    ]);
  });

  it('o que não é IF linear em VLRNOTA não vira faixa', () => {
    expect(trechosPorValorNota('VLRNOTA * 0.02', {})).toEqual([{ de: 0, ate: null, valor: null }]);
    expect(trechosPorValorNota('IF(VLRNOTA * VLRNOTA < 100, 1, 2)', {})).toEqual([
      { de: 0, ate: null, valor: null },
    ]);
    expect(trechosPorValorNota('VALOR + 5', { VALOR: 10 })).toEqual([{ de: 0, ate: null, valor: 15 }]);
  });
});
