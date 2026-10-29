import { normalizeError, unwrap } from './unwrap';
import { SESSAO_EXPIRADA } from './session-cookie';

type ClientFetchInit = Omit<RequestInit, 'body'> & {
  body?: unknown;
};

/**
 * Fetch do browser — só contra `/api/*` deste Next.
 *
 * O route handler é quem fala com a Nest e injeta a `X-API-KEY`.
 * Chamar a API Nest daqui vazaria a chave no Network do DevTools.
 */
export async function apiClient<T>(path: string, init: ClientFetchInit = {}): Promise<T> {
  const relative = path.startsWith('/') ? path : `/${path}`;
  const url = `/api${relative}`;

  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');

  let body: BodyInit | undefined;
  if (init.body !== undefined && init.body !== null) {
    if (typeof init.body === 'string' || init.body instanceof FormData) {
      body = init.body;
    } else {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(init.body);
    }
  }

  const res = await fetch(url, {
    method: init.method ?? (body ? 'POST' : 'GET'),
    headers,
    body,
    credentials: 'same-origin',
    signal: init.signal,
  });

  // O proxy já apagou o cookie: volta para esta mesma tela depois do login.
  if (res.headers.get(SESSAO_EXPIRADA)) {
    const aqui = window.location.pathname + window.location.search;
    window.location.assign(`/entrar?next=${encodeURIComponent(aqui)}`);
  }

  const json: unknown = await res.json().catch(() => null);

  if (!res.ok) {
    throw normalizeError(res.status, json);
  }

  return unwrap<T>(json);
}
