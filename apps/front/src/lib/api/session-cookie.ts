/** Nome do cookie httpOnly. O JS do browser não lê. */
export const COOKIE_SESSAO = 'b2b_session';

/** Cabeçalho do proxy `/api` quando a API recusou o token do cookie. */
export const SESSAO_EXPIRADA = 'x-sessao-expirada';

export const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

/**
 * O cookie leva só o token opaco da API: nada de vendedor, cliente ou
 * permissão. Esses dados ficam na sessão do servidor (`/gateway/sessao`).
 *
 * `strict`: o cookie não vai em requisição iniciada por outro site — quem
 * chega por link externo entra deslogado na primeira página.
 */
export function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    maxAge: COOKIE_MAX_AGE,
  };
}

/** O token do cookie. Cookie do formato antigo (JSON com o login) não vale. */
export function tokenDoCookie(raw: string | undefined | null): string | null {
  return raw && !raw.startsWith('{') ? raw : null;
}
