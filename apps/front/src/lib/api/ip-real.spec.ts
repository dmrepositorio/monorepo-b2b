// Front não tem runner de teste: roda sem dependências com
//   node --test apps/front/src/lib/api/ip-real.spec.ts
// (@ts-nocheck: importa .ts direto, e fica fora do jest da API).
// @ts-nocheck
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ipRealDoVisitante, repassarIp } from './ip-real.ts';

const h = (o) => ({ get: (n) => o[n] ?? null });

test('prefere cf-connecting-ip', () => {
  assert.equal(ipRealDoVisitante(h({ 'cf-connecting-ip': ' 200.1.1.1 ', 'x-forwarded-for': '9.9.9.9' })), '200.1.1.1');
});
test('sem cf usa o primeiro do x-forwarded-for, depois x-real-ip', () => {
  assert.equal(ipRealDoVisitante(h({ 'x-forwarded-for': '200.2.2.2, 172.18.0.1' })), '200.2.2.2');
  assert.equal(ipRealDoVisitante(h({ 'x-real-ip': '200.3.3.3' })), '200.3.3.3');
});
test('sem nada devolve null e não escreve cabeçalho', () => {
  assert.equal(ipRealDoVisitante(h({})), null);
  const sets = [];
  repassarIp(h({}), { set: (n, v) => sets.push([n, v]) });
  assert.deepEqual(sets, []);
});
test('repassarIp escreve cf-connecting-ip e x-forwarded-for coerentes', () => {
  const sets = {};
  repassarIp(h({ 'x-forwarded-for': '200.4.4.4, 10.0.0.1' }), { set: (n, v) => (sets[n] = v) });
  assert.deepEqual(sets, { 'cf-connecting-ip': '200.4.4.4', 'x-forwarded-for': '200.4.4.4' });
});
