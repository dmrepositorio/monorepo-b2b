import assert from 'node:assert/strict';
import test from 'node:test';
import { parecer, pendencias } from './autorizar.mjs';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const dito = (body, login = 'dono', editado = '1') => ({
  body,
  user: { login },
  created_at: '1',
  updated_at: editado,
});
const pr = { number: 7, head: { sha: A } };
const base = { sha: B, pr, ciVerde: true, dono: 'dono' };

test('libera com CI verde e QA aprovado na versão exata', () => {
  assert.deepEqual(pendencias({ ...base, comentarios: [dito(`QA: APROVADO ${A}\n\nok`)] }), []);
});

test('aprovação de outra versão, de outra pessoa ou editada não vale', () => {
  for (const c of [
    dito(`QA: APROVADO ${B}`),
    dito(`QA: APROVADO ${A}`, 'outro'),
    dito(`QA: APROVADO ${A}`, 'dono', '2'),
    dito(`> citando QA: APROVADO ${A}`),
    dito(`Exemplo:\n\`\`\`\nQA: APROVADO ${A}\n\`\`\``),
    dito('QA: APROVADO'),
  ])
    assert.equal(pendencias({ ...base, comentarios: [c] }).length, 1);
});

test('vale o último parecer', () => {
  const sim = dito(`QA: APROVADO ${A}`);
  const nao = dito(`QA: REPROVADO ${A}`);
  assert.equal(parecer([sim, nao], A, 'dono'), 'REPROVADO');
  assert.equal(parecer([nao, sim], A, 'dono'), 'APROVADO');
});

test('sem CI ou sem PR não publica', () => {
  const comentarios = [dito(`QA: APROVADO ${A}`)];
  assert.equal(pendencias({ ...base, ciVerde: false, comentarios }).length, 1);
  assert.equal(pendencias({ sha: B }).length, 1);
});
