import type { UsuarioSessao } from './types';

/** Nome do cookie httpOnly. O JS do browser não lê. */
export const COOKIE_SESSAO = 'b2b_session';

/** Cabeçalho do proxy `/api` quando a API recusou o token do cookie. */
export const SESSAO_EXPIRADA = 'x-sessao-expirada';

export const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

export type SessionCookie = {
  token: string;
  usuario: UsuarioSessao;
};

export function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: COOKIE_MAX_AGE,
  };
}

export function serializeSession(sessao: SessionCookie): string {
  return JSON.stringify(sessao);
}

export function parseSessionCookie(raw: string | undefined | null): SessionCookie | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SessionCookie>;
    if (!parsed?.token || !parsed?.usuario) return null;
    return { token: parsed.token, usuario: parsed.usuario };
  } catch {
    return null;
  }
}
