/** Mês de referência do painel (`AAAA-MM`). */
export type PeriodoMes = { ano: number; mes: number };

export function formatarMes(p: PeriodoMes): string {
  return `${String(p.ano).padStart(4, '0')}-${String(p.mes).padStart(2, '0')}`;
}

/** Primeiro dia do mês e o primeiro do seguinte (AAAA-MM-DD). */
export function limitesMes(p: PeriodoMes): { inicio: string; proximo: string } {
  const prox = p.mes === 12 ? { ano: p.ano + 1, mes: 1 } : { ano: p.ano, mes: p.mes + 1 };
  return { inicio: `${formatarMes(p)}-01`, proximo: `${formatarMes(prox)}-01` };
}
