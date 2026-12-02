// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { applyClientIpHeaders, resolveClientIp } from './client-ip';

describe('resolveClientIp', () => {
  it('prioriza cf-connecting-ip sobre x-forwarded-for e x-real-ip', () => {
    const headers = new Headers({
      'cf-connecting-ip': '203.0.113.10',
      'x-forwarded-for': '198.51.100.20, 10.0.0.1',
      'x-real-ip': '198.51.100.30',
    });

    expect(resolveClientIp(headers)).toBe('203.0.113.10');
  });

  it('usa apenas o primeiro IP de x-forwarded-for quando não há cf-connecting-ip', () => {
    const headers = new Headers({
      'x-forwarded-for': '198.51.100.42, 172.18.0.2, 10.0.0.1',
      'x-real-ip': '198.51.100.99',
    });

    expect(resolveClientIp(headers)).toBe('198.51.100.42');
  });

  it('usa x-real-ip como fallback quando cf-connecting-ip e x-forwarded-for não existem', () => {
    const headers = new Headers({
      'x-real-ip': '198.51.100.77',
    });

    expect(resolveClientIp(headers)).toBe('198.51.100.77');
  });

  it('aceita endereços IPv6 válidos (incluindo mapeamento IPv4 até 45 caracteres)', () => {
    expect(
      resolveClientIp(new Headers({ 'cf-connecting-ip': '2001:db8::1' })),
    ).toBe('2001:db8::1');

    expect(
      resolveClientIp(
        new Headers({
          'x-forwarded-for': '0000:0000:0000:0000:0000:ffff:192.168.100.228, 10.0.0.1',
        }),
      ),
    ).toBe('0000:0000:0000:0000:0000:ffff:192.168.100.228');
  });

  it('descarta valores inválidos (espaço, vírgula, >45 chars, texto ou formato inválido)', () => {
    const invalidos = [
      '203.0.113.10 198.51.100.1',
      '203.0.113.10,198.51.100.1',
      '203.0.113.10, 198.51.100.1',
      '1'.repeat(46),
      '0000:0000:0000:0000:0000:ffff:192.168.100.2281',
      'nao-e-um-ip',
      '999.999.999.999',
      '203.0.113.10:8080',
      '01.02.03.04',
      '2001:db8::1%eth0',
    ];

    for (const valor of invalidos) {
      expect(resolveClientIp(new Headers({ 'cf-connecting-ip': valor }))).toBeNull();
      expect(resolveClientIp(new Headers({ 'x-real-ip': valor }))).toBeNull();
    }

    expect(
      resolveClientIp(new Headers({ 'x-forwarded-for': 'lixo, 203.0.113.10' })),
    ).toBeNull();
    expect(
      resolveClientIp(new Headers({ 'x-forwarded-for': ', 203.0.113.10' })),
    ).toBeNull();
    expect(
      resolveClientIp(
        new Headers({ 'x-forwarded-for': '203.0.113.10 10.0.0.1, 172.18.0.2' }),
      ),
    ).toBeNull();

    const mockComEspaco = {
      get: (name: string) => (name === 'cf-connecting-ip' ? ' 203.0.113.10 ' : null),
    };
    expect(resolveClientIp(mockComEspaco)).toBeNull();
  });

  it('retorna null quando não há nenhum cabeçalho de IP', () => {
    expect(resolveClientIp(new Headers())).toBeNull();
  });
});

describe('applyClientIpHeaders', () => {
  it('envia CF-Connecting-IP e X-Forwarded-For com o mesmo IP quando válido', () => {
    const out = new Headers();
    applyClientIpHeaders(out, '203.0.113.55');

    expect(out.get('cf-connecting-ip')).toBe('203.0.113.55');
    expect(out.get('x-forwarded-for')).toBe('203.0.113.55');
  });

  it('não adiciona nenhum cabeçalho de IP quando o valor é null', () => {
    const out = new Headers();
    applyClientIpHeaders(out, null);

    expect(out.has('cf-connecting-ip')).toBe(false);
    expect(out.has('x-forwarded-for')).toBe(false);
  });
});
