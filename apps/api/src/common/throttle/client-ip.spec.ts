import { resolveClientIp } from './client-ip.util';
import { readPositiveIntEnv } from './throttle-config.util';

describe('resolveClientIp', () => {
  it('prioriza CF-Connecting-IP quando headers de proxy são confiáveis', () => {
    expect(
      resolveClientIp(
        {
          headers: {
            'cf-connecting-ip': ' 200.10.20.30 ',
            'x-forwarded-for': '198.51.100.1, 172.18.0.2',
            'x-real-ip': '198.51.100.2',
          },
          ip: '172.18.0.5',
        },
        true,
      ),
    ).toBe('200.10.20.30');
  });

  it('usa o primeiro IP de X-Forwarded-For quando não há CF-Connecting-IP', () => {
    expect(
      resolveClientIp(
        {
          headers: { 'x-forwarded-for': ' 198.51.100.10 , 172.18.0.2 ' },
          ip: '172.18.0.5',
        },
        true,
      ),
    ).toBe('198.51.100.10');
  });

  it('aceita header em formato array e cai para X-Real-IP, req.ip e socket', () => {
    expect(
      resolveClientIp(
        { headers: { 'cf-connecting-ip': ['200.1.2.3', '9.9.9.9'] }, ip: '10.0.0.1' },
        true,
      ),
    ).toBe('200.1.2.3');

    expect(
      resolveClientIp({ headers: { 'x-real-ip': '203.0.113.5' }, ip: '10.0.0.1' }, true),
    ).toBe('203.0.113.5');

    expect(resolveClientIp({ headers: {}, ip: '10.0.0.1' }, true)).toBe('10.0.0.1');
    expect(
      resolveClientIp({ headers: {}, socket: { remoteAddress: '10.0.0.2' } }, true),
    ).toBe('10.0.0.2');
    expect(resolveClientIp({}, true)).toBe('unknown');
  });

  it('ignora headers de proxy quando trustProxyHeaders=false', () => {
    expect(
      resolveClientIp(
        {
          headers: {
            'cf-connecting-ip': '200.10.20.30',
            'x-forwarded-for': '198.51.100.10',
          },
          ip: '172.18.0.5',
        },
        false,
      ),
    ).toBe('172.18.0.5');
  });

  it('separa clientes distintos atrás do mesmo proxy', () => {
    const a = resolveClientIp(
      { headers: { 'cf-connecting-ip': '200.1.1.1' }, ip: '172.18.0.2' },
      true,
    );
    const b = resolveClientIp(
      { headers: { 'cf-connecting-ip': '200.2.2.2' }, ip: '172.18.0.2' },
      true,
    );
    expect(a).not.toBe(b);
  });
});

describe('readPositiveIntEnv', () => {
  const ENV_NAME = 'TEST_B2B_15_THROTTLE_INT';

  afterEach(() => {
    delete process.env[ENV_NAME];
  });

  it('retorna o padrão quando a variável está ausente ou inválida', () => {
    expect(readPositiveIntEnv(ENV_NAME, 5)).toBe(5);

    for (const invalid of ['', '   ', '0', '-3', '2.5', 'abc', 'Infinity']) {
      process.env[ENV_NAME] = invalid;
      expect(readPositiveIntEnv(ENV_NAME, 5)).toBe(5);
    }
  });

  it('retorna o inteiro positivo configurado', () => {
    process.env[ENV_NAME] = ' 12 ';
    expect(readPositiveIntEnv(ENV_NAME, 5)).toBe(12);
  });
});
