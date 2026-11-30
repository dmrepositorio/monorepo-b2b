import { planejarFrete } from './frete-pedido';

it('CIF (Social paga): zera VLRFRETE e AD_FRTCALC e não soma na nota (pedido 4011477)', () => {
  const plano = planejarFrete({
    vlrfrete: 375.237924,
    cif_fob: 'C',
    descrfrete: 'PORTEX',
  });

  expect(plano.somarNaNota).toBe(0);
  expect(plano.campos).toEqual({
    AD_FRTCALC: 0,
    CIF_FOB: 'C',
    AD_DESCRCALCFRET: 'PORTEX',
    VLRFRETE: 0,
  });
});

it('FOB (cliente paga): registra o valor calculado e soma na nota', () => {
  const plano = planejarFrete({ vlrfrete: '120.5', cif_fob: 'F', descrfrete: 'PORTEX' });

  expect(plano.somarNaNota).toBe(120.5);
  expect(plano.campos).toEqual({
    AD_FRTCALC: 120.5,
    CIF_FOB: 'F',
    AD_DESCRCALCFRET: 'PORTEX',
  });
  expect(plano.campos).not.toHaveProperty('VLRFRETE'); // FOB soma pelo CACSP, não pelo saveRecord
});

it('Retirada/sem frete (S, R) e frete 0: não soma nada', () => {
  for (const cif_fob of ['S', 'R']) {
    const plano = planejarFrete({ vlrfrete: 0, cif_fob });
    expect(plano.somarNaNota).toBe(0);
    expect(plano.campos?.CIF_FOB).toBe(cif_fob);
  }
});

it('view sem resposta: cai na estimativa da tela, sem gravar campos', () => {
  expect(planejarFrete(null, 80)).toEqual({ campos: null, somarNaNota: 80 });
  expect(planejarFrete(null)).toEqual({ campos: null, somarNaNota: 0 });
});

it('view sem CIF_FOB e sem descrição: não inventa campos', () => {
  const plano = planejarFrete({ vlrfrete: 10, cif_fob: null, descrfrete: null });
  expect(plano.campos).toEqual({ AD_FRTCALC: 10 });
  expect(plano.somarNaNota).toBe(10);
});
