import 'server-only';

import { cookies, headers as headersDaRequisicao } from 'next/headers';
import { repassarIp } from './ip-real';
import { tokenDoCookie, COOKIE_SESSAO } from './session-cookie';
import { normalizeError, unwrap } from './unwrap';

function baseUrl() {
  const url = process.env.API_URL?.replace(/\/$/, '');
  if (!url) {
    throw new Error('API_URL não configurada. Copie front/.env.local.example para .env.local.');
  }
  return url;
}

function apiKey() {
  const key = process.env.API_KEY;
  if (!key) {
    throw new Error('API_KEY não configurada. Ela nunca pode ir para o browser.');
  }
  return key;
}

async function bearerFromCookie(): Promise<string | null> {
  return tokenDoCookie((await cookies()).get(COOKIE_SESSAO)?.value);
}

type ServerFetchInit = Omit<RequestInit, 'body'> & {
  body?: unknown;
  /** Quando já temos o token (ex.: logo após o login, antes do cookie). */
  token?: string | null;
  /** Aborta fetch SSR se ERP/API demorar demais (ms). Login não usa. */
  timeoutMs?: number;
};

/** Home e layout: fail-fast quando Sankhya não responde. */
export const SSR_VITRINE_TIMEOUT_MS = 5_000;

function signalComTimeout(
  externo: AbortSignal | null | undefined,
  timeoutMs: number | undefined,
): { signal?: AbortSignal; limpar: () => void } {
  if (!timeoutMs) return { signal: externo ?? undefined, limpar: () => {} };

  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);

  if (externo) {
    if (externo.aborted) controller.abort();
    else externo.addEventListener('abort', () => controller.abort(), { once: true });
  }

  return { signal: controller.signal, limpar: () => clearTimeout(id) };
}

/**
 * Fetch server-side contra a Nest. Injeta `X-API-KEY` e o Bearer do cookie.
 *
 * `cache: 'no-store'` de propósito: preço e estoque mudam por cliente
 * (`codtab`/`codparc`). Cachear GET misturaria tabela de um parceiro no
 * HTML de outro.
 */
export async function apiServer<T>(path: string, init: ServerFetchInit = {}): Promise<T> {
  const url = `${baseUrl()}${path.startsWith('/') ? path : `/${path}`}`;
  const token = init.token === undefined ? await bearerFromCookie() : init.token;

  const headers = new Headers(init.headers);
  headers.set('X-API-KEY', apiKey());
  headers.set('Accept', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  // Repassa o IP real do visitante (rate limit por IP na API). Fora de uma
  // requisição (build, script) não há cabeçalhos: segue sem.
  try {
    repassarIp(await headersDaRequisicao(), headers);
  } catch {
    /* sem contexto de requisição */
  }

  let body: BodyInit | undefined;
  if (init.body !== undefined && init.body !== null) {
    if (typeof init.body === 'string' || init.body instanceof FormData) {
      body = init.body;
    } else {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(init.body);
    }
  }

  const { signal, limpar } = signalComTimeout(init.signal, init.timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? (body ? 'POST' : 'GET'),
      headers,
      body,
      cache: 'no-store',
      signal,
    });
  } finally {
    limpar();
  }

  const json: unknown = await res.json().catch(() => null);

  if (!res.ok) {
    throw normalizeError(res.status, json);
  }

  return unwrap<T>(json);
}
