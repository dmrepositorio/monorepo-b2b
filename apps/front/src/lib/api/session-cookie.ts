/** Nome do cookie httpOnly. O JS do browser não lê. */
export const COOKIE_SESSAO = 'b2b_session';

/** Cabeçalho do proxy `/api` quando a API recusou o token do cookie. */
export const SESSAO_EXPIRADA = 'x-sessao-expirada';

/** Variável de ambiente server-only para sobrescrever o Max-Age (em segundos). */
export const ENV_SESSION_MAX_AGE = 'SESSION_MAX_AGE_SECONDS';

/** Default atual mantido (30 dias = 2.592.000 segundos). */
export const COOKIE_MAX_AGE_DEFAULT = 60 * 60 * 24 * 30;

/** @deprecated Use `resolveCookieMaxAge()` para respeitar `SESSION_MAX_AGE_SECONDS`. */
export const COOKIE_MAX_AGE = COOKIE_MAX_AGE_DEFAULT;

/**
 * Resolve o `Max-Age` (em segundos) do cookie `b2b_session` a partir da variável
 * de ambiente server-only `SESSION_MAX_AGE_SECONDS`.
 *
 * Mantém o default de 30 dias (`2592000`) quando a env está ausente, vazia ou
 * contém valor inválido (`<= 0`, decimal, texto ou inteiro fora de faixa segura).
 */
export function resolveCookieMaxAge(
  raw: string | undefined = process.env[ENV_SESSION_MAX_AGE],
): number {
  const texto = raw?.trim();
  if (!texto || !/^\d+$/.test(texto)) {
    return COOKIE_MAX_AGE_DEFAULT;
  }
  const segundos = Number(texto);
  if (!Number.isSafeInteger(segundos) || segundos <= 0) {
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
