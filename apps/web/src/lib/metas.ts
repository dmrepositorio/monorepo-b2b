export const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

export type Aumento = 'nenhum' | 'valor' | 'percentual';

const cent = (v: number) => Math.round(v * 100) / 100;

/**
 * Metas de `primeiro` (1 a 12) até dezembro, com a conta do assistente das
 * Metas Simplificadas do Sankhya. Meses anteriores ficam null.
 */
export function gerarMeses(p: {
  primeiro: number;
  valor: number;
  aumento: Aumento;
  acrescimo: number;
}): (number | null)[] {
  return MESES.map((_, i) => {
    const n = i + 1 - p.primeiro;
    if (n < 0) return null;
    if (p.aumento === 'valor') return cent(p.valor + n * p.acrescimo);
    if (p.aumento === 'percentual') return cent(p.valor * (1 + p.acrescimo / 100) ** n);
    return cent(p.valor);
  });
}

/** Divide o total pelos pesos, em centavos, sem sobrar nem faltar. */
export function repartir(total: number, pesos: number[]): number[] {
  const soma = pesos.reduce((s, p) => s + p, 0);
  const centavos = Math.round(total * 100);
  if (soma <= 0) return pesos.map(() => 0);
  const exatos = pesos.map((p) => (centavos * p) / soma);
  const partes = exatos.map(Math.floor);
  let sobra = centavos - partes.reduce((s, p) => s + p, 0);
  const ordem = exatos.map((e, i) => [e - partes[i], i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of ordem) {
    if (sobra <= 0) break;
    if (pesos[i] <= 0) continue;
    partes[i]++;
    sobra--;
  }
  return partes.map((p) => p / 100);
}
