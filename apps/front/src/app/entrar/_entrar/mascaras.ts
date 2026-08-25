/** Máscaras só desta tela. Não sobem pra lib: a fundação ainda não exporta. */
// TODO(fundação): candidato a util compartilhado de documento.

export function soDigitos(valor: string): string {
  return valor.replace(/\D/g, '');
}

export function mascaraCnpj(valor: string): string {
  const d = soDigitos(valor).slice(0, 14);
  const p1 = d.slice(0, 2);
  const p2 = d.slice(2, 5);
  const p3 = d.slice(5, 8);
  const p4 = d.slice(8, 12);
  const p5 = d.slice(12, 14);
  if (d.length <= 2) return p1;
  if (d.length <= 5) return `${p1}.${p2}`;
  if (d.length <= 8) return `${p1}.${p2}.${p3}`;
  if (d.length <= 12) return `${p1}.${p2}.${p3}/${p4}`;
  return `${p1}.${p2}.${p3}/${p4}-${p5}`;
}

export function mascaraCep(valor: string): string {
  const d = soDigitos(valor).slice(0, 8);
  if (d.length <= 5) return d;
  return `${d.slice(0, 5)}-${d.slice(5)}`;
}

/** WhatsApp: DDD + número. A API aceita no máximo 13 dígitos. */
export function mascaraTel(valor: string): string {
  const d = soDigitos(valor).slice(0, 13);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 11) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }
  return d;
}
