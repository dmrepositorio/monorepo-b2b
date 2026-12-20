import { GatewayTimeoutException, ServiceUnavailableException } from '@nestjs/common';
import { GatewayError } from '../erp-gateway/gateway.client';

export const MENSAGEM_TIMEOUT_ERP =
  'O ERP demorou demais para responder. Tente novamente em instantes.';

/**
 * Falha de comunicação com o Gateway vira o erro HTTP que as telas e o cache
 * do catálogo público já tratam: sem resposta ou 502–504 → 504 amigável;
 * Gateway sem credenciais → 503. O resto sobe como veio.
 */
export function erroAmigavel(e: unknown): unknown {
  if (!(e instanceof GatewayError)) return e;
  if (e.codigo === 'NAO_CONFIGURADO') {
    return new ServiceUnavailableException('Catálogo indisponível: a API Gateway do ERP não está configurada.');
  }
  if (e.codigo === 'SEM_RESPOSTA' || [502, 503, 504].includes(e.status)) {
    return new GatewayTimeoutException(MENSAGEM_TIMEOUT_ERP);
  }
  return e;
}

/** Roda `f` convertendo a falha do Gateway (ver erroAmigavel). */
export async function comErroAmigavel<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    throw erroAmigavel(e);
  }
}
