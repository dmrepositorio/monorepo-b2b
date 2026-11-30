import 'reflect-metadata';
// bcrypt é nativo e irrelevante aqui: evita depender do binário compilado.
jest.mock('bcrypt', () => ({}));
import { resolverIpReal } from './ip-real';
import { parseCorsOrigins } from '../cors-origins';
import { AuthController } from '../../modules/auth/auth.controller';

describe('resolverIpReal', () => {
  it('usa CF-Connecting-IP quando presente', () => {
    expect(resolverIpReal({ headers: { 'cf-connecting-ip': ' 200.1.2.3 ' }, ip: '172.18.0.5' }, true)).toBe('200.1.2.3');
  });
  it('aceita cabeçalho repetido (array) e usa o primeiro', () => {
    expect(resolverIpReal({ headers: { 'cf-connecting-ip': ['200.1.2.3', '9.9.9.9'] }, ip: 'x' }, true)).toBe('200.1.2.3');
  });
  it('sem o cabeçalho ou vazio cai em req.ip e depois no socket', () => {
    expect(resolverIpReal({ headers: {}, ip: '172.18.0.5' }, true)).toBe('172.18.0.5');
    expect(resolverIpReal({ headers: { 'cf-connecting-ip': '  ' }, ip: '10.0.0.1' }, true)).toBe('10.0.0.1');
    expect(resolverIpReal({ headers: {}, socket: { remoteAddress: '10.0.0.2' } }, true)).toBe('10.0.0.2');
    expect(resolverIpReal({})).toBe('desconhecido');
  });
  it('com confiarCf=false ignora o cabeçalho', () => {
    expect(resolverIpReal({ headers: { 'cf-connecting-ip': '200.1.2.3' }, ip: '172.18.0.5' }, false)).toBe('172.18.0.5');
  });
  it('dois clientes diferentes geram baldes diferentes', () => {
    const a = resolverIpReal({ headers: { 'cf-connecting-ip': '1.1.1.1' }, ip: 'proxy' }, true);
    const b = resolverIpReal({ headers: { 'cf-connecting-ip': '2.2.2.2' }, ip: 'proxy' }, true);
    expect(a).not.toBe(b);
  });
});

describe('parseCorsOrigins', () => {
  it('sem variável ou vazia mantém o comportamento antigo (true)', () => {
    expect(parseCorsOrigins(undefined)).toBe(true);
    expect(parseCorsOrigins('')).toBe(true);
    expect(parseCorsOrigins(' , ,')).toBe(true);
  });
  it('lista separada por vírgula, com espaços', () => {
    expect(parseCorsOrigins('https://b2b.x.com, https://painel-b2b.x.com ,')).toEqual([
      'https://b2b.x.com',
      'https://painel-b2b.x.com',
    ]);
  });
});

describe('limite do login', () => {
  it('POST login tem 10 tentativas por minuto', () => {
    const handler = AuthController.prototype.login;
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(10);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
  });
});
