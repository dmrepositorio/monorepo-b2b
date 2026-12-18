import { RegraFrete, calcularRegra, especificidade, fretesProprios, prazoDias } from './frete-proprio';

let id = 0;
const regra = (r: Partial<RegraFrete>): RegraFrete => ({
  id: ++id,
  codparctransp: 500,
  descricao: null,
  modalidade: null,
  coduf: null,
  codcid: null,
  cep_ini: null,
  cep_fim: null,
  valor_min: 0,
  valor_max: null,
  peso_min: 0,
  peso_max: null,
  valor_fixo: 0,
  percentual: 0,
  valor_kg: 0,
  pedagio_100kg: 0,
  minimo: 0,
  gratis_acima: null,
  prazo_dias: null,
  prioridade: 0,
  padrao: false,
  ativo: true,
  ...r,
});

const GO = 4;
const STA_HELENA = { codcid: 258, coduf: GO, cep: '75920000' };

describe('frete próprio: cálculo de uma regra', () => {
  it('fixo + % da nota + R$/kg + pedágio por fração de 100 kg', () => {
    const f = calcularRegra(
      regra({ valor_fixo: 15, percentual: 0.6, valor_kg: 0.2, pedagio_100kg: 4.5 }),
      { total: 5000, peso: 250 },
    );
    // 15 + 30 + 50 + 3 × 4,50
    expect(f.valor).toBe(108.5);
    expect(f.cif_fob).toBe('F');
    expect(f.conta).toContain('pedágio 3 × 4.5 = 13.5');
  });

  it('nunca abaixo do mínimo; mostra a partir de quanto fica grátis', () => {
    const f = calcularRegra(regra({ percentual: 1, minimo: 25, gratis_acima: 3000 }), { total: 800, peso: 0 });
    expect(f).toEqual(expect.objectContaining({ valor: 25, cif_fob: 'F', minimo_cif: 3000 }));
    expect(f.conta).toContain('abaixo do mínimo 25');
  });

  it('grátis acima do total: frete 0, CIF', () => {
    const f = calcularRegra(regra({ percentual: 1, minimo: 25, gratis_acima: 3000 }), { total: 3000, peso: 0 });
    expect(f).toEqual(expect.objectContaining({ valor: 0, cif_fob: 'C', minimo_cif: 0 }));
  });

  it('sem peso informado, os componentes por peso não entram', () => {
    expect(calcularRegra(regra({ valor_fixo: 10, valor_kg: 1, pedagio_100kg: 5 }), { total: 100, peso: 0 }).valor).toBe(10);
  });
});

describe('frete próprio: escolha da regra', () => {
  it('cidade > faixa de CEP > UF > qualquer', () => {
    expect(especificidade(regra({ codcid: 1, coduf: GO }))).toBe(3);
    expect(especificidade(regra({ cep_ini: '75000000', cep_fim: '75999999' }))).toBe(2);
    expect(especificidade(regra({ coduf: GO }))).toBe(1);
    expect(especificidade(regra({}))).toBe(0);
    const regras = [
      regra({ valor_fixo: 90 }),
      regra({ coduf: GO, valor_fixo: 70 }),
      regra({ cep_ini: '75900000', cep_fim: '75999999', valor_fixo: 50 }),
      regra({ coduf: GO, codcid: 258, valor_fixo: 30 }),
    ];
    expect(fretesProprios(regras, STA_HELENA, { total: 100, peso: 0 })[0].valor).toBe(30);
    expect(fretesProprios(regras, { ...STA_HELENA, codcid: 1 }, { total: 100, peso: 0 })[0].valor).toBe(50);
    expect(fretesProprios(regras, { codcid: 1, coduf: GO, cep: null }, { total: 100, peso: 0 })[0].valor).toBe(70);
    expect(fretesProprios(regras, { codcid: 9, coduf: 11, cep: null }, { total: 100, peso: 0 })[0].valor).toBe(90);
  });

  it('faixas de peso fazem a tabela de frete-peso; fora de todas as faixas não há opção', () => {
    const regras = [
      regra({ coduf: GO, peso_max: 100, valor_fixo: 40 }),
      regra({ coduf: GO, peso_min: 100.001, peso_max: 500, valor_fixo: 90 }),
    ];
    expect(fretesProprios(regras, STA_HELENA, { total: 1, peso: 80 })[0].valor).toBe(40);
    expect(fretesProprios(regras, STA_HELENA, { total: 1, peso: 300 })[0].valor).toBe(90);
    expect(fretesProprios(regras, STA_HELENA, { total: 1, peso: 900 })).toEqual([]);
  });

  it('uma opção por transportadora, em ordem de valor; inativa não entra; empate pela prioridade', () => {
    const r = fretesProprios(
      [
        regra({ codparctransp: 1, valor_fixo: 60 }),
        regra({ codparctransp: 2, valor_fixo: 20, prioridade: 5 }),
        regra({ codparctransp: 2, valor_fixo: 25, prioridade: 1 }),
        regra({ codparctransp: 3, valor_fixo: 1, ativo: false }),
      ],
      STA_HELENA,
      { total: 100, peso: 0 },
    );
    expect(r.map((f) => [f.regra.codparctransp, f.valor])).toEqual([
      [2, 25],
      [1, 60],
    ]);
  });

  it('prazo em dias úteis', () => {
    expect(prazoDias(null)).toBeNull();
    expect(prazoDias(1)).toBe('1 dia útil');
    expect(prazoDias(3)).toBe('3 dias úteis');
  });
});
