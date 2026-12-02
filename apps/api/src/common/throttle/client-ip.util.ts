type RequestLike = {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
};

function firstHeaderValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string,
): string | null {
  if (!headers) return null;
  const raw = headers[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return null;
  const first = value.split(',')[0]?.trim();
  return first || null;
}

/**
 * Resolve o IP real do cliente atrás de Cloudflare + Traefik.
 *
 * Sem isso, como `main.ts` não configura `trust proxy`, `req.ip` é sempre o IP
 * do proxy e o throttle por IP vira um balde global que bloqueia clientes
 * legítimos. Prioridade: `CF-Connecting-IP` -> primeiro IP de
 * `X-Forwarded-For` -> `X-Real-IP` -> `req.ip` -> `socket.remoteAddress`.
 *
 * Pode ser desligado com `THROTTLE_TRUST_PROXY_HEADERS=false` em ambientes sem
 * proxy confiável na frente da API.
 */
export function resolveClientIp(
  req: RequestLike,
  trustProxyHeaders = process.env.THROTTLE_TRUST_PROXY_HEADERS !== 'false',
): string {
  if (trustProxyHeaders) {
    const cfIp = firstHeaderValue(req.headers, 'cf-connecting-ip');
    if (cfIp) return cfIp;

    const forwarded = firstHeaderValue(req.headers, 'x-forwarded-for');
    if (forwarded) return forwarded;

    const realIp = firstHeaderValue(req.headers, 'x-real-ip');
    if (realIp) return realIp;
  }

  const direct = req.ip?.trim() || req.socket?.remoteAddress?.trim();
  return direct || 'unknown';
}
