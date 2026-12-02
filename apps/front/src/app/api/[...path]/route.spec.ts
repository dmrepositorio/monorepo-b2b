// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST, PUT } from './route';

describe('/api/[...path] proxy — repasse do IP do visitante', () => {
  const originalApiUrl = process.env.API_URL;
  const originalApiKey = process.env.API_KEY;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    process.env.API_URL = 'http://api.internal:8001/api';
    process.env.API_KEY = 'test-api-key';
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () =>
      new Response(JSON.stringify({ status: 'bad_request', error: 'Credenciais inválidas' }), {
        status: 400,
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

  it('encaminha IPs diferentes para dois visitantes distintos em POST gateway/login', async () => {
    const reqVisitanteA = new NextRequest('https://loja.test/api/gateway/login?type=seller', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'cf-connecting-ip': '203.0.113.11',
        'x-forwarded-for': '198.51.100.1, 172.18.0.2',
      },
      body: JSON.stringify({ username: 'vendedor1', password: '123' }),
    });

    const reqVisitanteB = new NextRequest('https://loja.test/api/gateway/login?type=seller', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '198.51.100.22, 172.18.0.2, 10.0.0.1',
      },
      body: JSON.stringify({ username: 'vendedor2', password: '456' }),
    });

    await POST(reqVisitanteA, { params: Promise.resolve({ path: ['gateway', 'login'] }) });
    await POST(reqVisitanteB, { params: Promise.resolve({ path: ['gateway', 'login'] }) });

    expect(fetchMock).toHaveBeenCalledTimes(2);

    const headersA = new Headers(fetchMock.mock.calls[0][1]?.headers);
    const headersB = new Headers(fetchMock.mock.calls[1][1]?.headers);

    expect(headersA.get('cf-connecting-ip')).toBe('203.0.113.11');
    expect(headersA.get('x-forwarded-for')).toBe('203.0.113.11');

    expect(headersB.get('cf-connecting-ip')).toBe('198.51.100.22');
    expect(headersB.get('x-forwarded-for')).toBe('198.51.100.22');

    expect(headersA.get('cf-connecting-ip')).not.toBe(headersB.get('cf-connecting-ip'));
    expect(headersA.get('x-forwarded-for')).not.toBe(headersB.get('x-forwarded-for'));
  });

  it('encaminha o IP do visitante em GET /user/exists e PUT /user/regenerate', async () => {
    const reqExists = new NextRequest('https://loja.test/api/user/exists/12345678000199', {
      method: 'GET',
      headers: { 'x-real-ip': '203.0.113.88' },
    });
    const reqRegenerate = new NextRequest('https://loja.test/api/user/regenerate/12345678000199', {
      method: 'PUT',
      headers: { 'cf-connecting-ip': '2001:db8::9' },
    });

    await GET(reqExists, { params: Promise.resolve({ path: ['user', 'exists', '12345678000199'] }) });
    await PUT(reqRegenerate, {
      params: Promise.resolve({ path: ['user', 'regenerate', '12345678000199'] }),
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);

    const headersExists = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(headersExists.get('cf-connecting-ip')).toBe('203.0.113.88');
    expect(headersExists.get('x-forwarded-for')).toBe('203.0.113.88');

    const headersRegen = new Headers(fetchMock.mock.calls[1][1]?.headers);
    expect(headersRegen.get('cf-connecting-ip')).toBe('2001:db8::9');
    expect(headersRegen.get('x-forwarded-for')).toBe('2001:db8::9');
  });

  it('não envia CF-Connecting-IP nem X-Forwarded-For quando não há IP válido', async () => {
    const reqSemIp = new NextRequest('https://loja.test/api/gateway/login?type=seller', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': 'invalido, 203.0.113.10',
      },
      body: JSON.stringify({ username: 'vendedor1', password: '123' }),
    });

    await POST(reqSemIp, { params: Promise.resolve({ path: ['gateway', 'login'] }) });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sentHeaders = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(sentHeaders.has('cf-connecting-ip')).toBe(false);
    expect(sentHeaders.has('x-forwarded-for')).toBe(false);
  });
});
