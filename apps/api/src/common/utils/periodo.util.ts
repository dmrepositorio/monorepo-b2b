/**
 * O `ate` de um filtro de período é inclusive: vira "< dia seguinte".
 *
 * Comparar com o próprio dia às 00:00 jogaria fora tudo que foi cadastrado na
 * data escolhida — e "de 01/07 até 31/07" tem que trazer o dia 31.
 */
export function diaSeguinte(dia: string): Date {
  const d = new Date(`${dia}T00:00:00`);
  d.setDate(d.getDate() + 1);
  return d;
}
