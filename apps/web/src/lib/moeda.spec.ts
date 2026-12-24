import { expect, it } from 'vitest';
import { lerMoeda } from './moeda';

it.each([
  ['1.500,50', 1500.5],
  ['R$ 150.000', 150000],
  ['1500.5', 1500.5],
  ['1500', 1500],
  ['1.234.567,89', 1234567.89],
  ['', null],
  ['-5', null],
  ['12,345', null],
  ['abc', null],
])('lerMoeda(%s) = %s', (t, v) => expect(lerMoeda(t)).toBe(v));
