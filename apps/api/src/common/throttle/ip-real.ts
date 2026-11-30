/** Resolve o IP real do cliente (puro, testável). Ver IpRealThrottlerGuard. */
export function resolverIpReal(
  req: { headers?: Record<string, string | string[] | undefined>; ip?: string; socket?: { remoteAddress?: string } },
  confiarCf = process.env.THROTTLE_CONFIAR_CF !== 'false',
): string {
  if (confiarCf) {
    const cf = req.headers?.['cf-connecting-ip'];
    const ip = Array.isArray(cf) ? cf[0] : cf;
    if (typeof ip === 'string' && ip.trim()) return ip.trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? 'desconhecido';
}
