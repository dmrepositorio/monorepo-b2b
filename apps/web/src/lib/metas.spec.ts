import { describe, expect, it } from 'vitest';
import { gerarMeses, repartir } from './metas';

describe('gerarMeses', () => {
  const base = { primeiro: 10, valor: 1000 };
  const fim = (m: (number | null)[]) => m.slice(8);
  it('segue a conta do assistente do Sankhya', () => {
    expect(fim(gerarMeses({ ...base, aumento: 'nenhum', acrescimo: 9 }))).toEqual([null, 1000, 1000, 1000]);
    expect(fim(gerarMeses({ ...base, aumento: 'valor', acrescimo: 50 }))).toEqual([null, 1000, 1050, 1100]);
    expect(fim(gerarMeses({ ...base, aumento: 'percentual', acrescimo: 10 }))).toEqual([null, 1000, 1100, 1210]);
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
