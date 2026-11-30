/** CORS_ORIGINS: lista separada por vírgula. Vazio = comportamento antigo (qualquer origem). */
export function parseCorsOrigins(valor?: string): string[] | true {
  const lista = (valor ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return lista.length ? lista : true;
}
