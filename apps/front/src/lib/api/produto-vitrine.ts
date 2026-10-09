import type { Produto } from './types';

const LIXO = /sem\s+descri|\bteste\b/i;

export function descricaoVitrine(nome: string | null | undefined): string | null {
  const t = nome?.trim();
  if (!t) return null;
  if (LIXO.test(t)) return null;
  return t;
}

/** Card/lista: sem nome, código 0 ou lixo de cadastro. */
export function produtoVitrineOk(p: Produto): boolean {
  if (!Number.isInteger(p.codprod) || p.codprod <= 0) return false;
  return descricaoVitrine(p.descrprod) != null;
}

export function soVitrine<T extends Produto>(lista: T[], limite: number): T[] {
  return lista.filter(produtoVitrineOk).slice(0, limite);
}
