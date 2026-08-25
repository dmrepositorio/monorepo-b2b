/** Formata no padrão brasileiro. `NaN`/nulo não deve chegar aqui — o `Price` já recusa. */
export function formatBRL(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}
