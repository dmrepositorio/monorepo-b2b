import type { Periodo } from './api';

/** Datas em AAAA-MM-DD, sempre no fuso de Brasília. */
export const hojeIso = (agora = new Date()) =>
  agora.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

export function somarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export const PERIODOS = [
  ['mes', 'Este mês'],
  ['hoje', 'Hoje'],
  ['7dias', 'Últimos 7 dias'],
  ['mes_passado', 'Mês passado'],
  ['90dias', 'Últimos 90 dias'],
  ['outro', 'Escolher datas'],
] as const;
export type OpcaoPeriodo = (typeof PERIODOS)[number][0];

export function periodoDe(opcao: OpcaoPeriodo, hoje = hojeIso()): Periodo {
  const inicioMes = `${hoje.slice(0, 7)}-01`;
  if (opcao === 'hoje') return { de: hoje, ate: hoje };
  if (opcao === '7dias') return { de: somarDias(hoje, -6), ate: hoje };
  if (opcao === '90dias') return { de: somarDias(hoje, -89), ate: hoje };
  if (opcao === 'mes_passado') {
    const ate = somarDias(inicioMes, -1);
    return { de: `${ate.slice(0, 7)}-01`, ate };
  }
  return { de: inicioMes, ate: hoje };
}

/** Por que o período não serve, ou null. O limite é o mesmo da API. */
export function erroPeriodo({ de, ate }: Periodo): string | null {
  if (!de || !ate) return 'Preencha as duas datas.';
  if (de > ate) return 'A data inicial é depois da final.';
  if (somarDias(de, 91) < ate) return 'Escolha um período de até 3 meses.';
  return null;
}

const dia = (iso: string, ano: boolean) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('pt-BR', {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    ...(ano ? { year: 'numeric' } : {}),
  });

/** "01/11 a 24/11/2026"; um dia só, "24/12/2026". */
export function textoPeriodo({ de, ate }: Periodo): string {
  if (de === ate) return dia(ate, true);
  return `${dia(de, de.slice(0, 4) !== ate.slice(0, 4))} a ${dia(ate, true)}`;
}
