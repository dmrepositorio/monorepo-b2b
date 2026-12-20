import { describe, expect, it } from 'vitest';
import { itensFrete, quemPaga } from './transporte';

describe('itensFrete', () => {
  it('monta codprod:qtd e a unidade só quando o produto tem alternativas', () => {
    expect(
      itensFrete([
        { codprod: 10, quantidade: 2, unidade: 'PC' },
        { codprod: 11, quantidade: 1.5, unidade: 'CX', unidades: [{}] },
        { codprod: 12, quantidade: 0, unidade: 'PC' },
      ]),
    ).toBe('10:2,11:1.5:CX');
    expect(itensFrete([])).toBe('');
  });
});

describe('quemPaga', () => {
  it('retirar no local e a combinar mostram o texto da opção', () => {
    const base = { codparc: -1, nome: 'Retirar no local', vlrfrete: 0, minimo_cif: 0, padrao: false } as const;
    expect(quemPaga({ ...base, cif_fob: 'D', descricao: 'Galpão 2' } as never)).toBe('Galpão 2');
    expect(quemPaga({ ...base, cif_fob: 'F', descricao: null } as never)).toBe('Frete por sua conta (FOB)');
  });
});
