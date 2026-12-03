import { isIP } from 'node:net';

const MAX_IP_LENGTH = 45;
const IP_CHARS_RE = /^[0-9a-fA-F:.]+$/;

function parseValidIp(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.length > MAX_IP_LENGTH) return null;
  if (/[\s,]/.test(value)) return null;
  if (!IP_CHARS_RE.test(value)) return null;
  return isIP(value) !== 0 ? value : null;
}

/**
 * Resolve e valida o IP do visitante a partir dos cabeçalhos recebidos pelo Next.
 *
 * Ordem de precedência:
 * 1) `cf-connecting-ip`
 * 2) primeiro IP de `x-forwarded-for`
 * 3) `x-real-ip`
 *
 * Valores com espaço, vírgula, mais de 45 caracteres ou formato IPv4/IPv6
 * inválido são descartados e viram `null`.
 */
export function resolveClientIp(headers: Pick<Headers, 'get'>): string | null {
  const cfIp = parseValidIp(headers.get('cf-connecting-ip'));
  if (cfIp) return cfIp;

  const rawForwarded = headers.get('x-forwarded-for');
  if (rawForwarded) {
    const firstForwarded = rawForwarded.split(',')[0]?.trim();
    const forwardedIp = parseValidIp(firstForwarded);
    if (forwardedIp) return forwardedIp;
  }

  const realIp = parseValidIp(headers.get('x-real-ip'));
  if (realIp) return realIp;

  return null;
}

/**
 * Propaga o IP único validado do visitante à API Nest em ambos os cabeçalhos
 * (`CF-Connecting-IP` e `X-Forwarded-For`). Sem IP válido, não envia nenhum.
 */
export function applyClientIpHeaders(target: Headers, ip: string | null): void {
  if (!ip) return;
  target.set('CF-Connecting-IP', ip);
  target.set('X-Forwarded-For', ip);
}
