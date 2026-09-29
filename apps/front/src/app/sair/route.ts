import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { COOKIE_SESSAO } from '@/lib/api/session-cookie';

/** Cookie inválido não pode ser apagado no render. O 401 manda pra cá. */
export async function GET(req: Request) {
  const store = await cookies();
  store.delete(COOKIE_SESSAO);
  return NextResponse.redirect(new URL('/entrar', req.url));
}
