import { HttpException, HttpStatus } from '@nestjs/common';
import { LoginLockoutService } from './login-lockout.service';

const ENV_KEYS = [
  'AUTH_LOGIN_LOCKOUT_MAX_ATTEMPTS',
  'AUTH_LOGIN_LOCKOUT_WINDOW_MS',
  'AUTH_LOGIN_LOCKOUT_DURATION_MS',
] as const;

function expectBlocked429(fn: () => void) {
  try {
    fn();
    throw new Error('Esperava HttpException 429, mas não lançou');
  } catch (err) {
    expect(err).toBeInstanceOf(HttpException);
    const httpErr = err as HttpException;
    expect(httpErr.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(httpErr.message).toContain('Muitas tentativas de login inválidas');
  }
}

describe('LoginLockoutService (B2B-15)', () => {
  beforeEach(() => {
    for (const k of ENV_KEYS) delete process.env[k];
  });

  afterEach(() => {
    jest.restoreAllMocks();
    for (const k of ENV_KEYS) delete process.env[k];
  });

  describe('formatação de chaves (identificador + IP)', () => {
    it('gera b2b:<cnpj_digitos>|<ip> e seller:<username_lower>|<ip>', () => {
      expect(
        LoginLockoutService.companyKey('01.784.496/0001-02', ' 198.51.100.10 '),
      ).toBe('b2b:01784496000102|198.51.100.10');

      expect(
        LoginLockoutService.vendorKey('  VENDEDOR.Teste  ', '2001:db8::1'),
      ).toBe('seller:vendedor.teste|2001:db8::1');
    });

    it('nunca produz string vazia no IP (cai no mesmo fallback unknown do guard)', () => {
      expect(LoginLockoutService.companyKey('01784496000102', '')).toBe(
        'b2b:01784496000102|unknown',
      );
      expect(LoginLockoutService.vendorKey('VENDEDOR', '   ')).toBe(
        'seller:vendedor|unknown',
      );
    });
  });

  describe('isolamento, limpeza e expiração (b2b e seller)', () => {
    it('isola bloqueio por par identificador + IP e clear limpa só o par correspondente', () => {
      const service = new LoginLockoutService();
      const cnpjXIpA = LoginLockoutService.companyKey('01784496000102', '198.51.100.1');
      const cnpjXIpB = LoginLockoutService.companyKey('01784496000102', '198.51.100.2');
      const cnpjYIpA = LoginLockoutService.companyKey('11222333000181', '198.51.100.1');

      for (let i = 0; i < 5; i++) {
        service.recordFailure(cnpjXIpA);
      }

      // (a) IP A no CNPJ X bloqueado
      expectBlocked429(() => service.assertNotBlocked(cnpjXIpA));
      // (b) IP B no CNPJ X livre
      expect(() => service.assertNotBlocked(cnpjXIpB)).not.toThrow();
      // (c) IP A no CNPJ Y livre
      expect(() => service.assertNotBlocked(cnpjYIpA)).not.toThrow();

      // (d) clear de (X, B) não limpa (X, A)
      service.clear(cnpjXIpB);
      expectBlocked429(() => service.assertNotBlocked(cnpjXIpA));

      // clear de (X, A) libera (X, A)
      service.clear(cnpjXIpA);
      expect(() => service.assertNotBlocked(cnpjXIpA)).not.toThrow();
    });

    it('aplica a mesma regra para seller (isolamento e limpeza por IP)', () => {
      const service = new LoginLockoutService();
      const sellerXIpA = LoginLockoutService.vendorKey('VENDEDOR.A', '198.51.100.10');
      const sellerXIpB = LoginLockoutService.vendorKey('vendedor.a', '198.51.100.20');
      const sellerYIpA = LoginLockoutService.vendorKey('VENDEDOR.B', '198.51.100.10');

      for (let i = 0; i < 5; i++) {
        service.recordFailure(sellerXIpA);
      }

      expectBlocked429(() => service.assertNotBlocked(sellerXIpA));
      expect(() => service.assertNotBlocked(sellerXIpB)).not.toThrow();
      expect(() => service.assertNotBlocked(sellerYIpA)).not.toThrow();

      service.clear(sellerXIpB);
      expectBlocked429(() => service.assertNotBlocked(sellerXIpA));
    });

    it('(g) libera automaticamente após a expiração do bloqueio e da janela', () => {
      process.env.AUTH_LOGIN_LOCKOUT_MAX_ATTEMPTS = '2';
      process.env.AUTH_LOGIN_LOCKOUT_WINDOW_MS = '10000';
      process.env.AUTH_LOGIN_LOCKOUT_DURATION_MS = '30000';

      let now = 1_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);

      const service = new LoginLockoutService();
      const key = LoginLockoutService.companyKey('01784496000102', '198.51.100.1');

      service.recordFailure(key);
      service.recordFailure(key);
      expectBlocked429(() => service.assertNotBlocked(key));

      // Ainda bloqueado antes do fim da duração
      now += 29_999;
      expectBlocked429(() => service.assertNotBlocked(key));

      // Expirou o bloqueio -> libera
      now += 1;
      expect(() => service.assertNotBlocked(key)).not.toThrow();

      // Janela expirada sem atingir o limite -> reinicia contagem
      service.recordFailure(key);
      now += 10_000;
      service.recordFailure(key);
      expect(() => service.assertNotBlocked(key)).not.toThrow();
    });
  });

  describe('(f) poda segura com teto baixo preservando bloqueio ativo', () => {
    it('remove primeiro entradas expiradas sem bloqueio ativo, preservando bloqueio ativo e entradas vigentes', () => {
      process.env.AUTH_LOGIN_LOCKOUT_MAX_ATTEMPTS = '2';
      process.env.AUTH_LOGIN_LOCKOUT_WINDOW_MS = '10000';
      process.env.AUTH_LOGIN_LOCKOUT_DURATION_MS = '60000';

      let now = 1_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);

      const service = new LoginLockoutService(3);
      const blockedKey = LoginLockoutService.companyKey('11111111000111', '10.0.0.1');
      const expiredKey = LoginLockoutService.companyKey('22222222000122', '10.0.0.2');
      const freshKey = LoginLockoutService.companyKey('33333333000133', '10.0.0.3');
      const triggerKey = LoginLockoutService.companyKey('44444444000144', '10.0.0.4');

      // bloqueia blockedKey em t=0 (lockedUntil = t+60s)
      service.recordFailure(blockedKey);
      service.recordFailure(blockedKey);

      // registra 1 falha em expiredKey em t=0 (windowEndsAt = t+10s, sem bloqueio)
      service.recordFailure(expiredKey);

      // avança 15s: expiredKey expirou; blockedKey continua bloqueada
      now += 15_000;

      // registra 1 falha em freshKey (vigente, sem bloqueio) -> size=3
      service.recordFailure(freshKey);

      // registra 1 falha em triggerKey -> size=4 > teto(3) -> poda fase 1 remove expiredKey
      service.recordFailure(triggerKey);

      // blockedKey continua bloqueada
      expectBlocked429(() => service.assertNotBlocked(blockedKey));

      // freshKey sobreviveu com 1 falha (mais 1 falha bloqueia)
      service.recordFailure(freshKey);
      expectBlocked429(() => service.assertNotBlocked(freshKey));
    });

    it('sem expiradas, remove primeiro as mais antigas sem bloqueio ativo e nunca derruba bloqueio ativo sob flood', () => {
      process.env.AUTH_LOGIN_LOCKOUT_MAX_ATTEMPTS = '2';
      process.env.AUTH_LOGIN_LOCKOUT_WINDOW_MS = '60000';
      process.env.AUTH_LOGIN_LOCKOUT_DURATION_MS = '60000';

      let now = 2_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);

      const service = new LoginLockoutService(3);
      const activeBlocked = LoginLockoutService.companyKey('11111111000111', '10.0.0.1');
      const oldestNonBlocked = LoginLockoutService.companyKey('22222222000122', '10.0.0.2');
      const newerNonBlocked = LoginLockoutService.companyKey('33333333000133', '10.0.0.3');
      const newestNonBlocked = LoginLockoutService.companyKey('44444444000144', '10.0.0.4');

      // activeBlocked é a entrada MAIS ANTIGA no Map
      service.recordFailure(activeBlocked);
      service.recordFailure(activeBlocked);

      now += 1_000;
      service.recordFailure(oldestNonBlocked);

      now += 1_000;
      service.recordFailure(newerNonBlocked);

      // estoura teto (3): nenhuma expirou -> fase 2 remove oldestNonBlocked, preservando activeBlocked
      now += 1_000;
      service.recordFailure(newestNonBlocked);

      expectBlocked429(() => service.assertNotBlocked(activeBlocked));

      // oldestNonBlocked foi removida na poda -> 1 falha nova não bloqueia (recomeça em 1)
      service.recordFailure(oldestNonBlocked);
      expect(() => service.assertNotBlocked(oldestNonBlocked)).not.toThrow();

      // flood de 30 chaves sem bloqueio nunca derruba activeBlocked
      for (let i = 10; i < 40; i++) {
        service.recordFailure(
          LoginLockoutService.vendorKey(`spray-${i}`, `198.51.100.${i}`),
        );
      }
      expectBlocked429(() => service.assertNotBlocked(activeBlocked));
    });

    it('remove bloqueio expirado na fase 1 mesmo que windowEndsAt ainda não tenha vencido', () => {
      process.env.AUTH_LOGIN_LOCKOUT_MAX_ATTEMPTS = '2';
      process.env.AUTH_LOGIN_LOCKOUT_WINDOW_MS = '60000';
      process.env.AUTH_LOGIN_LOCKOUT_DURATION_MS = '5000';

      let now = 3_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);

      const service = new LoginLockoutService(2);
      const expiredLock = LoginLockoutService.vendorKey('user.expirado', '10.0.0.1');
      const recentNonBlocked = LoginLockoutService.vendorKey('user.recente', '10.0.0.2');
      const newKey = LoginLockoutService.vendorKey('user.novo', '10.0.0.3');

      service.recordFailure(expiredLock);
      service.recordFailure(expiredLock); // lockedUntil = now + 5s, windowEndsAt = now + 60s

      now += 6_000; // bloqueio expirou, mas windowEndsAt ainda está no futuro
      service.recordFailure(recentNonBlocked);
      service.recordFailure(newKey); // estoura teto (2): fase 1 remove expiredLock, preservando recentNonBlocked

      // recentNonBlocked sobreviveu com 1 falha (próxima bloqueia)
      service.recordFailure(recentNonBlocked);
      expectBlocked429(() => service.assertNotBlocked(recentNonBlocked));
    });

    it('só remove bloqueios ativos por último quando todas as entradas estão com bloqueio ativo', () => {
      process.env.AUTH_LOGIN_LOCKOUT_MAX_ATTEMPTS = '1';
      process.env.AUTH_LOGIN_LOCKOUT_WINDOW_MS = '60000';
      process.env.AUTH_LOGIN_LOCKOUT_DURATION_MS = '60000';

      let now = 4_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);

      const service = new LoginLockoutService(2);
      const lock1 = LoginLockoutService.companyKey('11111111000111', '10.0.0.1');
      const lock2 = LoginLockoutService.companyKey('22222222000122', '10.0.0.2');
      const lock3 = LoginLockoutService.companyKey('33333333000133', '10.0.0.3');

      service.recordFailure(lock1);
      now += 1_000;
      service.recordFailure(lock2);
      now += 1_000;
      // teto=2, todas bloqueadas -> fase 3 remove o bloqueio mais antigo (lock1)
      service.recordFailure(lock3);

      expect(() => service.assertNotBlocked(lock1)).not.toThrow();
      expectBlocked429(() => service.assertNotBlocked(lock2));
      expectBlocked429(() => service.assertNotBlocked(lock3));
    });
  });
});
