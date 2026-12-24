import assert from 'node:assert/strict';
import test from 'node:test';
import { acimaDoTeto, baixarTeto, medir } from './regras.mjs';

const aviso = (ruleId, message) => ({ ruleId, message, severity: 1, line: 1 });

test('mede linhas, complexidade e nomes por arquivo', () => {
  const { medidas, erros } = medir([
    {
      arquivo: 'a.ts',
      messages: [
        aviso('max-lines', 'File has too many lines (700). Maximum allowed is 500.'),
        aviso('complexity', "Function 'x' has a complexity of 31. Maximum allowed is 20."),
        aviso('id-denylist', "Identifier 'data' is restricted."),
        aviso('id-denylist', "Identifier 'data' is restricted."),
        { ruleId: null, message: 'Parsing error', severity: 2, line: 3 },
      ],
    },
  ]);
  assert.deepEqual(medidas, {
    'max-lines a.ts': 700,
    'complexity a.ts#x': 31,
    'id-denylist a.ts': 2,
  });
  assert.equal(erros.length, 1);
});

test('antigo no teto passa; antigo que cresce e arquivo novo reprovam', () => {
  const teto = { 'max-lines a.ts': 700 };
  assert.deepEqual(acimaDoTeto({ 'max-lines a.ts': 700 }, teto), []);
  assert.equal(acimaDoTeto({ 'max-lines a.ts': 701 }, teto).length, 1);
  assert.equal(acimaDoTeto({ 'max-lines novo.ts': 501 }, teto).length, 1);
});

test('melhorar uma função antiga não libera outra nova', () => {
  const funcao = (nome, n) =>
    aviso('complexity', `Function '${nome}' has a complexity of ${n}. Maximum allowed is 20.`);
  const antes = medir([{ arquivo: 'a.ts', messages: [funcao('antiga', 23)] }]).medidas;
  const depois = medir([{ arquivo: 'a.ts', messages: [funcao('nova', 22)] }]).medidas;
  assert.equal(acimaDoTeto(depois, antes).length, 1);
});

test('função sem nome trocada por outra não herda o teto', () => {
  const de = (codigo, n) =>
    medir([
      {
        arquivo: 'a.ts',
        codigo,
        messages: [{ ...aviso('complexity', `Arrow function has a complexity of ${n}.`), line: 2 }],
      },
    ]).medidas;
  const antes = de('\n  itens.map((i) => {', 28);
  assert.equal(acimaDoTeto(de('\n  outros.filter((o) => {', 25), antes).length, 1);
  assert.equal(acimaDoTeto(de('\n    itens.map((i) => {', 25), antes).length, 0);
});

test('atualizar só baixa e nunca aceita novidade', () => {
  assert.deepEqual(baixarTeto({ a: 5, b: 9, novo: 3 }, { a: 7, b: 8, limpo: 4 }), { a: 5, b: 8 });
});
