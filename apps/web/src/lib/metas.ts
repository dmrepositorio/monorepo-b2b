export const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

export type Aumento = 'nenhum' | 'valor' | 'percentual';

const cent = (v: number) => Math.round(v * 100) / 100;

/**
 * Metas de `primeiro` a `ultimo` (1 a 12), com a conta do assistente das
 * Metas Simplificadas do Sankhya. Meses fora do período ficam null.
 */
export function gerarMeses(p: {
  primeiro: number;
  ultimo: number;
  valor: number;
  aumento: Aumento;
  acrescimo: number;
}): (number | null)[] {
  return MESES.map((_, i) => {
    const n = i + 1 - p.primeiro;
    if (n < 0 || i + 1 > p.ultimo) return null;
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

/**
 * Divide a meta da equipe num mês. Com `manter`, quem já tem meta fica como
 * está e só o que falta para o total é dividido entre os demais.
 */
export function dividirMes(
  total: number,
  atuais: { valor: number; percentual: number }[],
  modo: 'igual' | 'atual',
  manter: boolean,
): { valores: number[]; mantido: number; novos: number[] } {
  const fica = atuais.map((m) => manter && m.valor > 0);
  const mantido = cent(atuais.reduce((s, m, i) => s + (fica[i] ? m.valor : 0), 0));
  const partes = repartir(
    Math.max(0, cent(total - mantido)),
    atuais.map((m, i) => (fica[i] ? 0 : modo === 'igual' ? 1 : m.percentual)),
  );
  return {
    mantido,
    valores: atuais.map((m, i) => (fica[i] ? m.valor : partes[i])),
    novos: partes.filter((_, i) => !fica[i]),
  };
}
