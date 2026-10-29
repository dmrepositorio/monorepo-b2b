import { NextRequest, NextResponse } from 'next/server';
import { COOKIE_SESSAO, parseSessionCookie } from '@/lib/api/session-cookie';

/**
 * Confere a sessão na API a cada navegação de quem tem cookie.
 *
 * A sessão vence no servidor (1h parado, 24h desde o login, ou logout em
 * outro lugar), mas o cookie continua no browser. Sem esta checagem a página
 * seguiria "logada": várias telas engolem o erro da API e só mostrariam a
 * vitrine sem preço. Com 401, apaga o cookie e manda para o login guardando
 * a rota em `next`.
 */
export async function middleware(req: NextRequest) {
  const sessao = parseSessionCookie(req.cookies.get(COOKIE_SESSAO)?.value);
  if (!sessao) return NextResponse.next();

  // Prefetch de <Link> não é o usuário navegando: não renova nem derruba.
  if (req.headers.get('next-router-prefetch')) return NextResponse.next();

  const base = process.env.API_URL?.replace(/\/$/, '');
  const key = process.env.API_KEY;
  if (!base || !key) return NextResponse.next();

  let status: number;
  try {
    const res = await fetch(`${base}/gateway/me`, {
      headers: { 'X-API-KEY': key, Authorization: `Bearer ${sessao.token}` },
      cache: 'no-store',
    });
    status = res.status;
  } catch {
    // API fora do ar não é sessão vencida: deixa a página mostrar o erro.
    return NextResponse.next();
  }

  if (status !== 401) return NextResponse.next();

  const destino = new URL('/entrar', req.url);
  destino.searchParams.set('next', req.nextUrl.pathname + req.nextUrl.search);
  const res = NextResponse.redirect(destino);
  res.cookies.delete(COOKIE_SESSAO);
  return res;
}

export const config = {
  runtime: 'nodejs',
  // Só páginas: o proxy `/api` trata o 401 dele, e arquivo estático não
  // precisa de sessão.
  matcher: ['/((?!api/|_next/|.*\\..*).*)'],
};
