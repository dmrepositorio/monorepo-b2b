import type { MetaMes } from '../../lib/api';

export type LinhaMetas = {
  codvend: number;
  nome: string;
  tipo: number | null;
  ativo: boolean;
  meses: MetaMes[];
  total: number;
};

export const anoAtual = () => new Date().getFullYear();

/** Anos que a tela oferece: o passado para consulta e até dois à frente. */
export const limitesAno = (): [number, number] => [2000, anoAtual() + 2];

/** Sem centavos, para os 12 meses caberem na tela; o valor exato está na janela. */
export const curto = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
