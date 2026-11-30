/**
 * IP real do visitante para repassar à API Nest (rate limit por IP).
 * O Next chama a Nest pela rede interna: sem repassar, todos os clientes da
 * loja caem num único balde (o IP do container do front).
 * Puro e sem imports: testável com `node --test`.
 */
type Leitor = { get(nome: string): string | null };

export function ipRealDoVisitante(h: Leitor): string | null {
  const cf = h.get('cf-connecting-ip')?.trim();
  if (cf) return cf;
  const xff = h.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (xff) return xff;
  const real = h.get('x-real-ip')?.trim();
  return real || null;
}

/** Aplica os cabeçalhos de IP em `destino`; sem IP conhecido não toca em nada. */
export function repassarIp(entrada: Leitor, destino: { set(nome: string, valor: string): void }) {
  const ip = ipRealDoVisitante(entrada);
  if (!ip) return;
  destino.set('cf-connecting-ip', ip);
  destino.set('x-forwarded-for', ip);
}
