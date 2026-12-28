import 'server-only';
import { apiServer, SSR_VITRINE_TIMEOUT_MS } from './server';

export type PaginaRodape = { slug: string; titulo: string };

/**
 * Páginas institucionais marcadas para o rodapé da loja, na ordem definida no
 * painel. Falha aqui não derruba a página: sem páginas (ou com a API fora), o
 * rodapé mostra só os links fixos.
 */
export async function carregarPaginasRodape(): Promise<PaginaRodape[]> {
  try {
    return await apiServer<PaginaRodape[]>('/paginas/rodape', {
      timeoutMs: SSR_VITRINE_TIMEOUT_MS,
    });
  } catch {
    return [];
  }
}
