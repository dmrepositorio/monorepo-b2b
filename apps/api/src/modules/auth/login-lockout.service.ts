import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { getLoginLockoutConfig } from '../../common/throttle/throttle-config.util';
import { onlyDigits } from '../../common/utils/documento.util';

type LockoutEntry = {
  failures: number;
  windowEndsAt: number;
  lockedUntil: number;
};

export const LOGIN_LOCKOUT_MAX_ENTRIES = 'LOGIN_LOCKOUT_MAX_ENTRIES';
export const DEFAULT_MAX_TRACKED_ENTRIES = 10_000;

function normalizeClientIp(clientIp: string): string {
  const normalized = clientIp.trim();
  return normalized || 'unknown';
}

/**
 * Bloqueio temporário em memória por identificador de login (`cgc_cpf` ou
 * `username`) combinado com o IP real de origem (`<tipo>:<identificador>|<ip>`).
 *
 * Isolar por par identificador + IP evita que um atacante trave a conta de um
 * cliente legítimo usando um CNPJ público a partir de outro IP. O projeto não
 * utiliza Redis; ao ultrapassar o teto em memória, a poda remove primeiro
 * entradas já expiradas sem bloqueio ativo, depois as mais antigas sem bloqueio
 * ativo e mantém bloqueios ativos por último.
 */
@Injectable()
export class LoginLockoutService {
  private readonly entries = new Map<string, LockoutEntry>();
  private readonly maxTrackedEntries: number;

  constructor(
    @Optional()
    @Inject(LOGIN_LOCKOUT_MAX_ENTRIES)
    maxTrackedEntries = DEFAULT_MAX_TRACKED_ENTRIES,
  ) {
    this.maxTrackedEntries =
      Number.isInteger(maxTrackedEntries) && maxTrackedEntries > 0
        ? maxTrackedEntries
        : DEFAULT_MAX_TRACKED_ENTRIES;
  }

  static vendorKey(username: string, clientIp: string): string {
    return `seller:${username.trim().toLowerCase()}|${normalizeClientIp(clientIp)}`;
  }

  static companyKey(cgcCpf: string, clientIp: string): string {
    return `b2b:${onlyDigits(cgcCpf)}|${normalizeClientIp(clientIp)}`;
  }

  assertNotBlocked(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;

    const now = Date.now();
    if (entry.lockedUntil > now) {
      const remainingSec = Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000));
      throw new HttpException(
        `Muitas tentativas de login inválidas. Aguarde ${remainingSec} ` +
          `${remainingSec === 1 ? 'segundo' : 'segundos'} e tente novamente.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (
      (entry.lockedUntil > 0 && entry.lockedUntil <= now) ||
      entry.windowEndsAt <= now
    ) {
      this.entries.delete(key);
    }
  }

  recordFailure(key: string): void {
    const { maxAttempts, windowMs, durationMs } = getLoginLockoutConfig();
    const now = Date.now();
    const existing = this.entries.get(key);

    const isActivelyBlocked = existing !== undefined && existing.lockedUntil > now;
    const expired =
      !existing ||
      (!isActivelyBlocked &&
        (existing.windowEndsAt <= now || existing.lockedUntil > 0));

    const entry: LockoutEntry = expired
      ? { failures: 1, windowEndsAt: now + windowMs, lockedUntil: 0 }
      : { ...existing, failures: existing.failures + 1 };

    if (entry.failures >= maxAttempts) {
      entry.lockedUntil = now + durationMs;
    }

    this.entries.delete(key);
    this.entries.set(key, entry);

    if (this.entries.size > this.maxTrackedEntries) {
      this.prune(now);
    }
  }

  clear(key: string): void {
    this.entries.delete(key);
  }

  resetAll(): void {
    this.entries.clear();
  }

  private prune(now: number): void {
    // 1. Remove primeiro entradas já expiradas e sem bloqueio ativo.
    for (const [k, entry] of this.entries) {
      if (
        entry.lockedUntil <= now &&
        (entry.lockedUntil > 0 || entry.windowEndsAt <= now)
      ) {
        this.entries.delete(k);
      }
    }

    if (this.entries.size <= this.maxTrackedEntries) {
      return;
    }

    // 2. Depois remove as mais antigas sem bloqueio ativo.
    for (const [k, entry] of this.entries) {
      if (this.entries.size <= this.maxTrackedEntries) {
        return;
      }
      if (entry.lockedUntil <= now) {
        this.entries.delete(k);
      }
    }

    // 3. Entradas com bloqueio ativo são as últimas a sair.
    while (this.entries.size > this.maxTrackedEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
  }
}
