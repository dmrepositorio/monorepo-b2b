// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { headersMock, cookiesMock } = vi.hoisted(() => ({
  headersMock: vi.fn<() => Promise<Headers>>(),
  cookiesMock: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  headers: headersMock,
  cookies: cookiesMock,
}));

import { apiServer } from './server';

describe('apiServer — repasse do IP do visitante', () => {
  const originalApiUrl = process.env.API_URL;
  const originalApiKey = process.env.API_KEY;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    process.env.API_URL = 'http://api.internal:8001/api';
    process.env.API_KEY = 'test-api-key';
    headersMock.mockReset();
    cookiesMock.mockReset();
    cookiesMock.mockResolvedValue({ get: () => undefined });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ status: 'success', data: { ok: true } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalApiUrl === undefined) delete process.env.API_URL;
    else process.env.API_URL = originalApiUrl;
    if (originalApiKey === undefined) delete process.env.API_KEY;
    else process.env.API_KEY = originalApiKey;
  });

  it('repassa CF-Connecting-IP e X-Forwarded-For com o IP do visitante no login B2B', async () => {
    headersMock.mockResolvedValueOnce(
      new Headers({
        'cf-connecting-ip': '203.0.113.71',
        'x-forwarded-for': '198.51.100.5, 172.18.0.2',
      }),
    );

    await apiServer('/gateway/login?type=b2b', {
      method: 'POST',
      body: { cgc_cpf: '12345678000199', password: 'secret' },
      token: null,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sentHeaders = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(sentHeaders.get('cf-connecting-ip')).toBe('203.0.113.71');
    expect(sentHeaders.get('x-forwarded-for')).toBe('203.0.113.71');
  });

  it('segue sem quebrar e sem cabeçalhos de IP quando headers() falha fora de requisição', async () => {
    headersMock.mockRejectedValueOnce(new Error('headers was called outside a request scope'));

    const res = await apiServer<{ ok: boolean }>('/health', { token: null });

    expect(res).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sentHeaders = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(sentHeaders.has('cf-connecting-ip')).toBe(false);
    expect(sentHeaders.has('x-forwarded-for')).toBe(false);
  });
});
