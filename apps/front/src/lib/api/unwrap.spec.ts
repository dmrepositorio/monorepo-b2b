import { describe, expect, it } from 'vitest';
import { MENSAGEM_429_PADRAO, normalizeError } from './unwrap';

describe('normalizeError — tratamento de 429 (B2B-34)', () => {
  it('preserva a mensagem clara devolvida pelo filtro da API em 429', () => {
    const err = normalizeError(429, {
      status: 'exception',
      trace_id: 'trace-1',
      show: true,
      error: 'Muitas tentativas. Aguarde um momento e tente novamente.',
    });

    expect(err.status).toBe(429);
    expect(err.message).toBe(
      'Muitas tentativas. Aguarde um momento e tente novamente.',
    );
  });

  it('substitui texto cru de ThrottlerException por mensagem clara em 429', () => {
    const doEnvelope = normalizeError(429, {
      status: 'exception',
      show: true,
      error: 'ThrottlerException: Too Many Requests',
    });
    expect(doEnvelope.message).toBe(MENSAGEM_429_PADRAO);
    expect(doEnvelope.message).not.toMatch(/ThrottlerException/i);

    const doNestPadrao = normalizeError(429, {
      statusCode: 429,
      message: 'ThrottlerException: Too Many Requests',
    });
    expect(doNestPadrao.message).toBe(MENSAGEM_429_PADRAO);
    expect(doNestPadrao.message).not.toMatch(/ThrottlerException/i);

    const semCorpo = normalizeError(429, null);
    expect(semCorpo.message).toBe(MENSAGEM_429_PADRAO);
  });
});
