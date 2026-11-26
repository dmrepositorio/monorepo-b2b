// @ts-nocheck (importa .ts direto para rodar com node --test, sem dependências)
// Roda sem dependências: node --test apps/api/src/modules/order/frete-pedido.spec.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planejarFrete } from './frete-pedido.ts';

test('CIF (Social paga): zera VLRFRETE e AD_FRTCALC e não soma na nota (pedido 4011477)', () => {
  const plano = planejarFrete({
    vlrfrete: 375.237924,
    cif_fob: 'C',
    descrfrete: 'PORTEX',
  });

  assert.equal(plano.somarNaNota, 0);
  assert.deepEqual(plano.campos, {
    AD_FRTCALC: 0,
    CIF_FOB: 'C',
    AD_DESCRCALCFRET: 'PORTEX',
    VLRFRETE: 0,
  });
});

test('FOB (cliente paga): registra o valor calculado e soma na nota', () => {
  const plano = planejarFrete({ vlrfrete: '120.5', cif_fob: 'F', descrfrete: 'PORTEX' });

  assert.equal(plano.somarNaNota, 120.5);
  assert.deepEqual(plano.campos, {
    AD_FRTCALC: 120.5,
    CIF_FOB: 'F',
    AD_DESCRCALCFRET: 'PORTEX',
  });
  assert.ok(!('VLRFRETE' in plano.campos!), 'FOB soma pelo CACSP, não pelo saveRecord');
});

test('Retirada/sem frete (S, R) e frete 0: não soma nada', () => {
  for (const cif_fob of ['S', 'R']) {
    const plano = planejarFrete({ vlrfrete: 0, cif_fob });
    assert.equal(plano.somarNaNota, 0);
    assert.equal(plano.campos?.CIF_FOB, cif_fob);
  }
});

test('view sem resposta: cai na estimativa da tela, sem gravar campos', () => {
  assert.deepEqual(planejarFrete(null, 80), { campos: null, somarNaNota: 80 });
  assert.deepEqual(planejarFrete(null), { campos: null, somarNaNota: 0 });
});

test('view sem CIF_FOB e sem descrição: não inventa campos', () => {
  const plano = planejarFrete({ vlrfrete: 10, cif_fob: null, descrfrete: null });
  assert.deepEqual(plano.campos, { AD_FRTCALC: 10 });
  assert.equal(plano.somarNaNota, 10);
});
