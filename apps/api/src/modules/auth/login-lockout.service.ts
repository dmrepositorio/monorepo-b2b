import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { getLoginLockoutConfig } from '../../common/throttle/throttle-config.util';
import { onlyDigits } from '../../common/utils/documento.util';

type LockoutEntry = {
  failures: number;
  windowEndsAt: number;
  lockedUntil: number;
};

const MAX_TRACKED_IDENTIFIERS = 10_000;

/**
 * Bloqueio temporário em memória por identificador de login (`cgc_cpf` ou
 * `username`), independente do IP de origem.
 *
 * O projeto não utiliza Redis; manter o estado em memória com limpeza
 * oportunista protege contra brute-force distribuído sem introduzir nova
 * infraestrutura.
 */
@Injectable()
export class LoginLockoutService {
  private readonly entries = new Map<string, LockoutEntry>();

  static vendorKey(username: string): string {
    return `seller:${username.trim().toLowerCase()}`;
  }

  static companyKey(cgcCpf: string): string {
    return `b2b:${onlyDigits(cgcCpf)}`;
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

    const expired =
      !existing ||
      existing.windowEndsAt <= now ||
      (existing.lockedUntil > 0 && existing.lockedUntil <= now);

    const entry: LockoutEntry = expired
      ? { failures: 1, windowEndsAt: now + windowMs, lockedUntil: 0 }
      : { ...existing, failures: existing.failures + 1 };

    if (entry.failures >= maxAttempts) {
      entry.lockedUntil = now + durationMs;
    }

    this.entries.delete(key);
    this.entries.set(key, entry);

    if (this.entries.size > MAX_TRACKED_IDENTIFIERS) {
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
    for (const [k, entry] of this.entries) {
      if (entry.lockedUntil <= now && entry.windowEndsAt <= now) {
        this.entries.delete(k);
      }
    }

    while (this.entries.size > MAX_TRACKED_IDENTIFIERS) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
  }
}
