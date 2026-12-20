/** Palavras que a busca ignora (como no ERP). */
export const CONECTIVOS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'COM', 'PARA']);

/** Maiúsculas, sem acento e com espaços simples. */
export function normalizar(valor: string | null | undefined): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Código sem ponto, traço, barra e espaço: "0003320.40" e "332040" se acham. */
export function limparCodigo(valor: string | null | undefined): string {
  return String(valor ?? '')
    .toUpperCase()
    .replace(/[.\-/\s]/g, '');
}

/** Palavras da busca, sem acento e sem conectivo. */
export function palavrasDaBusca(termo: string): string[] {
  const alvo = normalizar(termo);
  const palavras = alvo.split(' ').filter((w) => w && !CONECTIVOS.has(w));
  return palavras.length > 0 ? palavras : alvo ? [alvo] : [];
}

/** Escapa `%`, `_` e `\` para um LIKE do Postgres. */
export function escaparLike(valor: string): string {
  return valor.replace(/[\\%_]/g, (c) => `\\${c}`);
}
