import { describe, expect, it } from 'vitest';
import { dividirMes, gerarMeses, repartir } from './metas';

describe('gerarMeses', () => {
  const base = { primeiro: 10, ultimo: 12, valor: 1000 };
  const fim = (m: (number | null)[]) => m.slice(8);
  it('segue a conta do assistente do Sankhya', () => {
    expect(fim(gerarMeses({ ...base, aumento: 'nenhum', acrescimo: 9 }))).toEqual([null, 1000, 1000, 1000]);
    expect(fim(gerarMeses({ ...base, aumento: 'valor', acrescimo: 50 }))).toEqual([null, 1000, 1050, 1100]);
    expect(fim(gerarMeses({ ...base, aumento: 'percentual', acrescimo: 10 }))).toEqual([null, 1000, 1100, 1210]);
    expect(fim(gerarMeses({ ...base, ultimo: 10, aumento: 'nenhum', acrescimo: 0 }))).toEqual([null, 1000, null, null]);
  });
});

describe('repartir', () => {
  it('soma exatamente o total, em centavos', () => {
    expect(repartir(100, [1, 1, 1])).toEqual([33.34, 33.33, 33.33]);
    const p = repartir(100000, Array(28).fill(3.57));
    expect(Math.round(p.reduce((s, x) => s + x * 100, 0))).toBe(10_000_000);
  });
  it('peso zero não recebe nada', () => {
    expect(repartir(0.05, [0, 1, 1])).toEqual([0, 0.03, 0.02]);
    expect(repartir(10, [0, 0])).toEqual([0, 0]);
  });
});

describe('dividirMes', () => {
  const m = (valor: number, percentual = 0) => ({ valor, percentual });
  it('mantém quem já tem meta e divide só o que falta', () => {
    expect(dividirMes(100, [m(40, 100), m(0), m(0)], 'igual', true)).toEqual({ mantido: 40, valores: [40, 30, 30], novos: [30, 30] });
    expect(dividirMes(30, [m(40), m(0)], 'igual', true).valores).toEqual([40, 0]);
  });
  it('sem manter, divide tudo de novo', () => {
    expect(dividirMes(100, [m(40, 75), m(0, 25)], 'atual', false).valores).toEqual([75, 25]);
  });
});
