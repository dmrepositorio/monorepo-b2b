import 'server-only';

import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { COOKIE_SESSAO, tokenDoCookie } from '@/lib/api/session-cookie';
import { apiServer } from '@/lib/api/server';
import type { UsuarioSessao } from '@/lib/api/types';
import { ehVendedor } from './vendedor';

/**
 * Quem está logado, lido da sessão no servidor da API — o cookie só tem o
 * token. É esta leitura que decide se preço e busca por placa entram no
 * HTML, não um check no client depois do paint.
 *
 * `cache`: layout e página pedem a sessão no mesmo render; uma chamada só.
 */
export const getSession = cache(async (): Promise<UsuarioSessao | null> => {
  const token = await getToken();
  if (!token) return null;
  try {
    const dados = await apiServer<UsuarioSessao | Record<string, never>>('/gateway/sessao', {
      token,
    });
    return 'nomeusu' in dados ? (dados as UsuarioSessao) : null;
  } catch {
    // Sessão vencida o middleware já mandou para o login; API fora do ar
    // mostra a loja deslogada em vez de quebrar a página.
    return null;
  }
});

export async function getToken(): Promise<string | null> {
  return tokenDoCookie((await cookies()).get(COOKIE_SESSAO)?.value);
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
