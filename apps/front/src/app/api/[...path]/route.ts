import { NextRequest, NextResponse } from 'next/server';
import {
  COOKIE_SESSAO,
  SESSAO_EXPIRADA,
  cookieOptions,
  tokenDoCookie,
} from '@/lib/api/session-cookie';
import type { LoginApiResponse } from '@/lib/api/types';
import { repassarIp } from '@/lib/api/ip-real';

export const dynamic = 'force-dynamic';

function nestBase() {
  const url = process.env.API_URL?.replace(/\/$/, '');
  if (!url) {
    throw new Error('API_URL não configurada');
  }
  return url;
}

function isLogin(path: string[], method: string) {
  return method === 'POST' && path[0] === 'gateway' && path[1] === 'login';
}

async function proxy(req: NextRequest, path: string[]) {
  const key = process.env.API_KEY;
  if (!key) {
    return NextResponse.json(
      { status: 'exception', error: 'API_KEY não configurada' },
      { status: 500 },
    );
  }

  const target = `${nestBase()}/${path.join('/')}${req.nextUrl.search}`;
  const token = tokenDoCookie(req.cookies.get(COOKIE_SESSAO)?.value);

  const headers = new Headers();
  headers.set('X-API-KEY', key);
  headers.set('Accept', req.headers.get('accept') ?? 'application/json');

  // IP real do visitante: sem isto a API enxerga só o container do front e o
  // limite (login incluso) vira um balde único para toda a loja.
  repassarIp(req.headers, headers);

  const contentType = req.headers.get('content-type');
  if (contentType) headers.set('Content-Type', contentType);

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const method = req.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const body = hasBody ? await req.arrayBuffer() : undefined;

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method,
      headers,
      body,
      cache: 'no-store',
    });
  } catch {
    return NextResponse.json(
      { status: 'exception', error: 'API indisponível' },
      { status: 502 },
    );
  }

  const raw = await upstream.arrayBuffer();
  const outHeaders = new Headers();
  const pass = ['content-type', 'content-disposition', 'cache-control'];
  for (const name of pass) {
    const v = upstream.headers.get(name);
    if (v) outHeaders.set(name, v);
  }

  const out = new NextResponse(raw, {
    status: upstream.status,
    headers: outHeaders,
  });

  // Token recusado = sessão vencida no servidor. Apaga o cookie e avisa o
  // `apiClient`, que leva para o login. Sem cookie, o 401 é outra coisa.
  if (upstream.status === 401 && token) {
    out.cookies.delete(COOKIE_SESSAO);
    out.headers.set(SESSAO_EXPIRADA, '1');
  }

  // Login pelo proxy também grava o cookie e tira o JWT do JSON.
  // Sem isso, um POST via apiClient deixaria o token no response do browser.
  if (isLogin(path, method) && upstream.ok) {
    try {
      const json = JSON.parse(new TextDecoder().decode(raw)) as {
        status?: string;
        data?: LoginApiResponse;
      };
      const data = json?.data;
      if (data && 'autorizado' in data && data.autorizado && data.token) {
        const res = NextResponse.json(
          { status: 'success', data: { autorizado: true, usuario: data.usuario } },
          { status: upstream.status },
        );
        res.cookies.set(
          COOKIE_SESSAO,
          data.token,
          cookieOptions(),
        );
        return res;
      }
    } catch {
      // Corpo inesperado: devolve o upstream como veio.
    }
  }

  return out;
}

type Ctx = { params: Promise<{ path: string[] }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  return proxy(req, (await ctx.params).path);
}
export async function POST(req: NextRequest, ctx: Ctx) {
  return proxy(req, (await ctx.params).path);
}
export async function PUT(req: NextRequest, ctx: Ctx) {
  return proxy(req, (await ctx.params).path);
}
export async function PATCH(req: NextRequest, ctx: Ctx) {
  return proxy(req, (await ctx.params).path);
}
export async function DELETE(req: NextRequest, ctx: Ctx) {
  return proxy(req, (await ctx.params).path);
}
