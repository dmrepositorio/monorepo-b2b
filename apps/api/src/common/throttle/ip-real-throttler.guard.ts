import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate limit por IP real do cliente.
 *
 * A API fica atrás de Cloudflare + Traefik: sem isto o `req.ip` é o do proxy e
 * o limite vira um balde único para todos os clientes (pentest 26/11: 5
 * requisições anônimas por minuto travavam a verificação de código e a troca
 * de senha de todo mundo, e o login ficava sem limite efetivo).
 *
 * O `CF-Connecting-IP` só é confiável enquanto a origem aceitar tráfego apenas
 * da Cloudflare (firewall da VPS). Com THROTTLE_CONFIAR_CF=false volta ao
 * `req.ip`.
 */
@Injectable()
export class IpRealThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    if (process.env.THROTTLE_CONFIAR_CF !== 'false') {
      const cf = req.headers?.['cf-connecting-ip'];
      const ip = Array.isArray(cf) ? cf[0] : cf;
      if (typeof ip === 'string' && ip.trim()) return ip.trim();
    }
    return req.ip ?? req.socket?.remoteAddress ?? 'desconhecido';
  }
}
