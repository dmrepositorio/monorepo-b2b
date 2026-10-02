/**
 * Regras de `agrupamento_minimo`.
 *
 * O ERP recusa o pedido inteiro com "deve ser negociado em múltiplos de X"
 * se a quantidade sair do passo. O stepper trava antes — senão o cliente
 * só descobre no envio.
 *
 * Nulo ou ≤1 significa unidade a unidade (passo 1, mínimo 1).
 */

export function passo(agrupamentoMinimo: number | null | undefined): number {
  return agrupamentoMinimo && agrupamentoMinimo > 1 ? agrupamentoMinimo : 1;
}

export function minimo(agrupamentoMinimo: number | null | undefined): number {
  return passo(agrupamentoMinimo);
}

export function quantidadeValida(
  qty: number,
  agrupamentoMinimo: number | null | undefined,
): boolean {
  const p = passo(agrupamentoMinimo);
  const m = minimo(agrupamentoMinimo);
  return qty >= m && qty % p === 0;
}

/** Próximo múltiplo válido acima de `qty` (se `qty` já é válido, sobe um passo). */
export function proximoValidoAcima(
  qty: number,
  agrupamentoMinimo: number | null | undefined,
): number {
  const p = passo(agrupamentoMinimo);
  const m = minimo(agrupamentoMinimo);
  if (qty < m) return m;
  const resto = qty % p;
  return resto === 0 ? qty + p : qty + (p - resto);
}

/** Próximo múltiplo válido abaixo. `allowZero` zera em vez de parar no mínimo. */
export function proximoValidoAbaixo(
  qty: number,
  agrupamentoMinimo: number | null | undefined,
  allowZero = false,
): number {
  const p = passo(agrupamentoMinimo);
  const m = minimo(agrupamentoMinimo);
  const candidato = qty % p === 0 ? qty - p : qty - (qty % p);
  if (allowZero && candidato < m) return 0;
  return Math.max(m, candidato);
}

/**
 * Encaixa `qty` no múltiplo, sempre para cima.
 * Para baixo o ERP aceitaria, mas vender menos do que o cliente pediu
 * sem avisar é pior do que arredondar uma unidade.
 */
export function normalizar(
  qty: number,
  agrupamentoMinimo: number | null | undefined,
): number {
  const p = passo(agrupamentoMinimo);
  const m = minimo(agrupamentoMinimo);
  if (!Number.isFinite(qty) || qty <= m) return m;
  const resto = qty % p;
  return resto === 0 ? qty : qty + (p - resto);
}
