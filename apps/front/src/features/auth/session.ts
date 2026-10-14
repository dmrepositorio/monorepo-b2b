import 'server-only';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { COOKIE_SESSAO, parseSessionCookie } from '@/lib/api/session-cookie';
import type { UsuarioSessao } from '@/lib/api/types';
import { ehVendedor } from './vendedor';

/**
 * Lê o cookie no servidor. É esta leitura que decide se preço e busca
 * por placa entram no HTML — não um check no client depois do paint.
 */
export async function getSession(): Promise<UsuarioSessao | null> {
  const raw = (await cookies()).get(COOKIE_SESSAO)?.value;
  return parseSessionCookie(raw)?.usuario ?? null;
}

export async function getToken(): Promise<string | null> {
  const raw = (await cookies()).get(COOKIE_SESSAO)?.value;
  return parseSessionCookie(raw)?.token ?? null;
}

/** Páginas protegidas. Sem sessão, manda para `/entrar`. */
export async function requireSession(): Promise<UsuarioSessao> {
  const sessao = await getSession();
  if (!sessao) redirect('/entrar');
  return sessao;
}

/** Área do vendedor. Empresa logada volta para a loja. */
export async function requireVendedor(): Promise<UsuarioSessao> {
  const sessao = await requireSession();
  if (!ehVendedor(sessao)) redirect('/');
  return sessao;
}
