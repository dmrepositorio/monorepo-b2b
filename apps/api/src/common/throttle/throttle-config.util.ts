/** Lê um inteiro positivo de variável de ambiente; valor ausente ou inválido cai no padrão. */
export function readPositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

export const THROTTLE_DEFAULTS = {
  LOGIN_LIMIT: 5,
  LOGIN_TTL_MS: 60_000,
  LOGIN_LOCKOUT_MAX_ATTEMPTS: 5,
  LOGIN_LOCKOUT_WINDOW_MS: 60_000,
  LOGIN_LOCKOUT_DURATION_MS: 60_000,
  USER_EXISTS_LIMIT: 5,
  USER_EXISTS_TTL_MS: 60_000,
  USER_REGISTER_LIMIT: 5,
  USER_REGISTER_TTL_MS: 60_000,
  USER_REGENERATE_LIMIT: 3,
  USER_REGENERATE_TTL_MS: 60_000,
  USER_PASSWORD_REDEFINE_LIMIT: 3,
  USER_PASSWORD_REDEFINE_TTL_MS: 60_000,
} as const;

export function getLoginThrottleLimit(): number {
  return readPositiveIntEnv(
    'AUTH_LOGIN_THROTTLE_LIMIT',
    THROTTLE_DEFAULTS.LOGIN_LIMIT,
  );
}

export function getLoginThrottleTtlMs(): number {
  return readPositiveIntEnv(
    'AUTH_LOGIN_THROTTLE_TTL_MS',
    THROTTLE_DEFAULTS.LOGIN_TTL_MS,
  );
}

export function getLoginLockoutConfig() {
  return {
    maxAttempts: readPositiveIntEnv(
      'AUTH_LOGIN_LOCKOUT_MAX_ATTEMPTS',
      THROTTLE_DEFAULTS.LOGIN_LOCKOUT_MAX_ATTEMPTS,
    ),
    windowMs: readPositiveIntEnv(
      'AUTH_LOGIN_LOCKOUT_WINDOW_MS',
      THROTTLE_DEFAULTS.LOGIN_LOCKOUT_WINDOW_MS,
    ),
    durationMs: readPositiveIntEnv(
      'AUTH_LOGIN_LOCKOUT_DURATION_MS',
      THROTTLE_DEFAULTS.LOGIN_LOCKOUT_DURATION_MS,
    ),
  };
}

export function getUserExistsThrottleLimit(): number {
  return readPositiveIntEnv(
    'USER_EXISTS_THROTTLE_LIMIT',
    THROTTLE_DEFAULTS.USER_EXISTS_LIMIT,
  );
}

export function getUserExistsThrottleTtlMs(): number {
  return readPositiveIntEnv(
    'USER_EXISTS_THROTTLE_TTL_MS',
    THROTTLE_DEFAULTS.USER_EXISTS_TTL_MS,
  );
}

export function getUserRegisterThrottleLimit(): number {
  return readPositiveIntEnv(
    'USER_REGISTER_THROTTLE_LIMIT',
    THROTTLE_DEFAULTS.USER_REGISTER_LIMIT,
  );
}

export function getUserRegisterThrottleTtlMs(): number {
  return readPositiveIntEnv(
    'USER_REGISTER_THROTTLE_TTL_MS',
    THROTTLE_DEFAULTS.USER_REGISTER_TTL_MS,
  );
}

export function getUserRegenerateThrottleLimit(): number {
  return readPositiveIntEnv(
    'USER_REGENERATE_THROTTLE_LIMIT',
    THROTTLE_DEFAULTS.USER_REGENERATE_LIMIT,
  );
}

export function getUserRegenerateThrottleTtlMs(): number {
  return readPositiveIntEnv(
    'USER_REGENERATE_THROTTLE_TTL_MS',
    THROTTLE_DEFAULTS.USER_REGENERATE_TTL_MS,
  );
}

export function getUserPasswordRedefineThrottleLimit(): number {
  return readPositiveIntEnv(
    'USER_PASSWORD_REDEFINE_THROTTLE_LIMIT',
    THROTTLE_DEFAULTS.USER_PASSWORD_REDEFINE_LIMIT,
  );
}

export function getUserPasswordRedefineThrottleTtlMs(): number {
  return readPositiveIntEnv(
    'USER_PASSWORD_REDEFINE_THROTTLE_TTL_MS',
    THROTTLE_DEFAULTS.USER_PASSWORD_REDEFINE_TTL_MS,
  );
}
