import { describe, expect, it } from 'vitest';
import type { MetaVendedor } from '@/lib/api/types';
import { linhasDetalhamento } from './meses';

const meta = (extra: Partial<MetaVendedor> = {}) =>
  ({
    tem_meta: true,
    meta_mes: 1000,
    realizado_mes: 500,
    venda_mes: 500,
    devolucao_mes: 0,
    pedidos_mes: 2,
    pedidos_mes_valor: 600,
    ...extra,
  }) as MetaVendedor;

const rotulos = (m: MetaVendedor, atual: boolean) => linhasDetalhamento(m, atual).map((l) => l.rotulo);

describe('linhasDetalhamento — Donos MC', () => {
  it('some quando o excedente vem null ou ausente (API Gateway)', () => {
    expect(rotulos(meta({ excedente_mes: null }), true)).not.toContain('Donos MC');
    expect(rotulos(meta({ excedente_mes: null }), false)).not.toContain('Donos MC');
    expect(rotulos(meta(), true)).not.toContain('Donos MC');
  });

  it('aparece quando o valor existe', () => {
    expect(rotulos(meta({ excedente_mes: 0 }), true)).toContain('Donos MC');
    expect(rotulos(meta({ excedente_mes: 12.5 }), false)).toContain('Donos MC');
  });
});
