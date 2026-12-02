import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COOKIE_MAX_AGE,
  COOKIE_MAX_AGE_DEFAULT,
  COOKIE_MAX_AGE_MAX,
  COOKIE_MAX_AGE_MIN,
  ENV_SESSION_MAX_AGE,
  cookieOptions,
  resolveCookieMaxAge,
  tokenDoCookie,
} from './session-cookie';

describe('session-cookie (B2B-22)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('resolveCookieMaxAge', () => {
    it('mantém default de 30 dias (2592000s) quando env não está definida', () => {
      vi.stubEnv(ENV_SESSION_MAX_AGE, '');
      expect(COOKIE_MAX_AGE_DEFAULT).toBe(2_592_000);
      expect(COOKIE_MAX_AGE).toBe(2_592_000);
      expect(resolveCookieMaxAge(undefined)).toBe(2_592_000);
      expect(resolveCookieMaxAge()).toBe(2_592_000);
    });

    it('aceita inteiro canônico dentro da faixa [300, 2592000] via SESSION_MAX_AGE_SECONDS', () => {
      expect(COOKIE_MAX_AGE_MIN).toBe(300);
      expect(COOKIE_MAX_AGE_MAX).toBe(2_592_000);

      vi.stubEnv(ENV_SESSION_MAX_AGE, '300');
      expect(resolveCookieMaxAge()).toBe(300);

      vi.stubEnv(ENV_SESSION_MAX_AGE, '43200');
      expect(resolveCookieMaxAge()).toBe(43_200);

      vi.stubEnv(ENV_SESSION_MAX_AGE, '  604800  ');
      expect(resolveCookieMaxAge()).toBe(604_800);

      vi.stubEnv(ENV_SESSION_MAX_AGE, '2592000');
      expect(resolveCookieMaxAge()).toBe(2_592_000);
    });

    it.each([
      '',
      '   ',
      '0',
      '007',
      '0300',
      '299',
      '2592001',
      '-1',
      '-300',
      '-2592000',
      '+3600',
      'abc',
      '3600s',
      '12.5',
      '300.0',
      '1e4',
      'NaN',
      'Infinity',
      '99999999999999999999999',
    ])('faz fallback seguro para 30 dias com valor fora da faixa ou inválido (%s)', (valorInvalido) => {
      vi.stubEnv(ENV_SESSION_MAX_AGE, valorInvalido);
      expect(resolveCookieMaxAge()).toBe(COOKIE_MAX_AGE_DEFAULT);
    });
  });

  describe('cookieOptions', () => {
    it('preserva flags HttpOnly, Secure em produção, SameSite=strict e path=/', () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv(ENV_SESSION_MAX_AGE, '86400');

      expect(cookieOptions()).toEqual({
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        path: '/',
        maxAge: 86_400,
      });
    });

    it('usa default de 30 dias e secure=false fora de produção', () => {
      vi.stubEnv('NODE_ENV', 'development');
      vi.stubEnv(ENV_SESSION_MAX_AGE, '');

      expect(cookieOptions()).toEqual({
        httpOnly: true,
        secure: false,
        sameSite: 'strict',
        path: '/',
        maxAge: 2_592_000,
      });
    });
  });

  describe('tokenDoCookie', () => {
    it('aceita token opaco e rejeita vazio ou formato JSON legado', () => {
      expect(tokenDoCookie('tok_opaco_ficticio_123')).toBe('tok_opaco_ficticio_123');
      expect(tokenDoCookie('{"nomeusu":"legacy"}')).toBeNull();
      expect(tokenDoCookie('')).toBeNull();
      expect(tokenDoCookie(null)).toBeNull();
      expect(tokenDoCookie(undefined)).toBeNull();
    });
  });
});
