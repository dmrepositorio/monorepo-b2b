import { createHmac, timingSafeEqual } from 'node:crypto';

export type MercadoPagoSignatureParts = {
  ts: string;
  v1: string;
};

/**
 * Interpreta o cabeçalho `x-signature` do Mercado Pago (`ts=...,v1=...`).
 * Rejeita valores ausentes, malformados ou fora do formato esperado.
 */
export function parseMercadoPagoSignatureHeader(
  header: string | undefined,
): MercadoPagoSignatureParts | null {
  if (!header || typeof header !== 'string') return null;

  let ts = '';
  let v1 = '';

  for (const parte of header.split(',')) {
    const idx = parte.indexOf('=');
    if (idx <= 0) continue;
    const chave = parte.slice(0, idx).trim().toLowerCase();
    const valor = parte.slice(idx + 1).trim();
    if (chave === 'ts') ts = valor;
    if (chave === 'v1') v1 = valor;
  }

  if (!/^\d{1,20}$/.test(ts)) return null;
  if (!/^[0-9a-f]{64}$/i.test(v1)) return null;

  return { ts, v1: v1.toLowerCase() };
}

/**
 * Monta o manifest oficial de assinatura do webhook do Mercado Pago:
 * `id:<data.id em minúsculas>;request-id:<x-request-id>;ts:<ts>;`
 */
export function buildMercadoPagoManifest(params: {
  dataId: string;
  requestId: string;
  ts: string;
}): string {
  return `id:${params.dataId.trim().toLowerCase()};request-id:${params.requestId.trim()};ts:${params.ts.trim()};`;
}

/**
 * Valida a assinatura HMAC-SHA256 do Mercado Pago usando comparação em tempo
 * constante (`crypto.timingSafeEqual`).
 */
export function verifyMercadoPagoSignature(params: {
  xSignature?: string;
  xRequestId?: string;
  dataId?: string;
  secret?: string | null;
}): boolean {
  const secret = params.secret?.trim();
  const requestId = params.xRequestId?.trim();
  const dataId = params.dataId?.trim();
  if (!secret || !requestId || !dataId) return false;

  const parsed = parseMercadoPagoSignatureHeader(params.xSignature);
  if (!parsed) return false;

  const manifest = buildMercadoPagoManifest({
    dataId,
    requestId,
    ts: parsed.ts,
  });

  const expected = createHmac('sha256', secret).update(manifest).digest();
  const provided = Buffer.from(parsed.v1, 'hex');

  if (expected.length !== provided.length) return false;
  return timingSafeEqual(expected, provided);
}
