import { describe, expect, it } from 'vitest';
import nextConfig from '../../../next.config';

function parseDirectives(csp: string): Record<string, string[]> {
  const mapa: Record<string, string[]> = {};
  for (const parte of csp.split(';')) {
    const limpa = parte.trim();
    if (!limpa) continue;
    const [diretiva, ...valores] = limpa.split(/\s+/);
    mapa[diretiva] = valores;
  }
  return mapa;
}

describe('next.config.ts — CSP Report-Only com Mercado Pago (item 7)', () => {
  it('mantém Content-Security-Policy-Report-Only com todos os domínios exigidos do Mercado Pago', async () => {
    expect(nextConfig.headers).toBeTypeOf('function');
    const grupos = await nextConfig.headers!();
    const headers = grupos.flatMap((g) => g.headers);

    const cspReportOnly = headers.find(
      (h) => h.key === 'Content-Security-Policy-Report-Only',
    );
    const cspEnforced = headers.find(
      (h) => h.key === 'Content-Security-Policy',
    );

    // Report-Only preservado (não trocado por header bloqueante)
    expect(cspReportOnly).toBeTruthy();
    expect(cspEnforced).toBeUndefined();

    const diretivas = parseDirectives(cspReportOnly!.value);

    // script-src: sdk.mercadopago.com e http2.mlstatic.com
    expect(diretivas['script-src']).toEqual(
      expect.arrayContaining([
        "'self'",
        'https://sdk.mercadopago.com',
        'https://http2.mlstatic.com',
      ]),
    );

    // frame-src: *.mercadopago.com, *.mercadopago.com.br, *.mercadolibre.com
    expect(diretivas['frame-src']).toEqual(
      expect.arrayContaining([
        'https://*.mercadopago.com',
        'https://*.mercadopago.com.br',
        'https://*.mercadolibre.com',
      ]),
    );

    // connect-src: api.mercadopago.com, api.mercadolibre.com, sdk.mercadopago.com, events.mercadopago.com
    expect(diretivas['connect-src']).toEqual(
      expect.arrayContaining([
        "'self'",
        'https://api.mercadopago.com',
        'https://api.mercadolibre.com',
        'https://sdk.mercadopago.com',
        'https://events.mercadopago.com',
      ]),
    );

    // img-src: self, data: e as imagens do Mercado Pago (http2.mlstatic.com).
    // Desde as integrações configuráveis (cb01f79) a loja aceita qualquer
    // https: (o host das fotos é do painel), que já cobre o mlstatic; sem
    // o https: genérico, o domínio tem de estar escrito.
    const img = diretivas['img-src'];
    expect(img).toEqual(expect.arrayContaining(["'self'", 'data:']));
    expect(img.includes('https:') || img.includes('https://http2.mlstatic.com')).toBe(true);
    expect(img).not.toContain('http:');
    expect(img).not.toContain('*');
  });
});
