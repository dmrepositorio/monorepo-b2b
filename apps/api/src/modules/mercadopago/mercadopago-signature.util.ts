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
 * Tolerância máxima (em segundos) entre o `ts` assinado pelo Mercado Pago e o
 * relógio do servidor para mitigar ataques de replay (B1 / F9: 5 minutos).
 */
export const MERCADOPAGO_WEBHOOK_TOLERANCIA_SEGUNDOS = 300;

/**
 * Converte o campo `ts` do `x-signature` para Unix timestamp em segundos.
 * O Mercado Pago pode enviar `ts` em segundos (10 dígitos) ou milissegundos (13 dígitos).
 */
export function normalizarTimestampParaSegundos(ts: string): number | null {
  if (!/^\d{1,20}$/.test(ts)) return null;
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return null;
  return ts.length >= 13 ? Math.floor(n / 1000) : Math.floor(n);
}

/**
 * Valida a assinatura HMAC-SHA256 do Mercado Pago usando comparação em tempo
 * constante (`crypto.timingSafeEqual`) e janela temporal de 5 minutos no `ts`.
 */
export function verifyMercadoPagoSignature(params: {
  xSignature?: string;
  xRequestId?: string;
  dataId?: string;
  secret?: string | null;
  /** Relógio de referência em ms (padrão `Date.now()`). */
  nowMs?: number;
  /** Tolerância em segundos (padrão 300s = 5 minutos). */
  toleranceSeconds?: number;
}): boolean {
  const secret = params.secret?.trim();
  const requestId = params.xRequestId?.trim();
  const dataId = params.dataId?.trim();
  if (!secret || !requestId || !dataId) return false;

  const parsed = parseMercadoPagoSignatureHeader(params.xSignature);
  if (!parsed) return false;

  // B1 / F9: rejeita ts fora da janela de tolerância (padrão 5 minutos).
  const tsSegundos = normalizarTimestampParaSegundos(parsed.ts);
  const agoraSegundos = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const tolerancia =
    params.toleranceSeconds ?? MERCADOPAGO_WEBHOOK_TOLERANCIA_SEGUNDOS;
  if (
    tsSegundos === null ||
    Math.abs(agoraSegundos - tsSegundos) > tolerancia
  ) {
    return false;
  }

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
