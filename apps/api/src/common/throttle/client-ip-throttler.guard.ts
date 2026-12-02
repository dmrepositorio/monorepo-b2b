import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { resolveClientIp } from './client-ip.util';

export const THROTTLE_ERROR_MESSAGE =
  'Muitas tentativas. Aguarde um momento e tente novamente.';

/**
 * Guard global de rate limit baseado no IP real do cliente.
 *
 * Substitui o `ThrottlerGuard` padrão para evitar que todos os clientes
 * compartilhem o mesmo balde (IP do proxy Traefik/Cloudflare).
 */
@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
  protected errorMessage = THROTTLE_ERROR_MESSAGE;

  protected async getTracker(req: Record<string, any>): Promise<string> {
    return resolveClientIp(req);
  }
}
