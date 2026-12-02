/** Nome do cookie httpOnly. O JS do browser não lê. */
export const COOKIE_SESSAO = 'b2b_session';

/** Cabeçalho do proxy `/api` quando a API recusou o token do cookie. */
export const SESSAO_EXPIRADA = 'x-sessao-expirada';

/** Variável de ambiente server-only para sobrescrever o Max-Age (em segundos). */
export const ENV_SESSION_MAX_AGE = 'SESSION_MAX_AGE_SECONDS';

/** Limite mínimo aceito para `SESSION_MAX_AGE_SECONDS` (5 minutos = 300 segundos). */
export const COOKIE_MAX_AGE_MIN = 300;

/** Default atual mantido e limite máximo aceito (30 dias = 2.592.000 segundos). */
export const COOKIE_MAX_AGE_DEFAULT = 60 * 60 * 24 * 30;

/** Limite máximo aceito para `SESSION_MAX_AGE_SECONDS` (30 dias = 2.592.000 segundos). */
export const COOKIE_MAX_AGE_MAX = COOKIE_MAX_AGE_DEFAULT;

/** @deprecated Use `resolveCookieMaxAge()` para respeitar `SESSION_MAX_AGE_SECONDS`. */
export const COOKIE_MAX_AGE = COOKIE_MAX_AGE_DEFAULT;

/**
 * Resolve o `Max-Age` (em segundos) do cookie `b2b_session` a partir da variável
 * de ambiente server-only `SESSION_MAX_AGE_SECONDS`.
 *
 * Aceita apenas inteiro decimal canônico (sem zeros à esquerda) na faixa
 * `[300, 2592000]` segundos (5 minutos a 30 dias). Qualquer valor ausente,
 * vazio, fora da faixa ou inválido (texto, decimal, negativo, `0`, overflow,
 * `"007"`) cai no default de 30 dias (`2592000`).
 */
export function resolveCookieMaxAge(
  raw: string | undefined = process.env[ENV_SESSION_MAX_AGE],
): number {
  const texto = raw?.trim();
  if (!texto || !/^[1-9]\d*$/.test(texto)) {
    return COOKIE_MAX_AGE_DEFAULT;
  }
  const segundos = Number(texto);
  if (
    !Number.isSafeInteger(segundos) ||
    segundos < COOKIE_MAX_AGE_MIN ||
    segundos > COOKIE_MAX_AGE_MAX
  ) {
    return COOKIE_MAX_AGE_DEFAULT;
  }
  return segundos;
}

/**
 * O cookie leva só o token opaco da API: nada de vendedor, cliente ou
 * permissão. Esses dados ficam na sessão do servidor (`/gateway/sessao`).
 *
 * `strict`: o cookie não vai em requisição iniciada por outro site — quem
 * chega por link externo entra deslogado na primeira página.
 */
export function cookieOptions(maxAge: number = resolveCookieMaxAge()) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    maxAge,
  };
}

/** O token do cookie. Cookie do formato antigo (JSON com o login) não vale. */
export function tokenDoCookie(raw: string | undefined | null): string | null {
  return raw && !raw.startsWith('{') ? raw : null;
}
