import { SESSAO_EXPIRADA } from './api/session-cookie';
import { salvarBlobPdf } from './orcamento-pdf';

/** Baixa um PDF da API pelo proxy autenticado do Next e salva com o nome dado. */
export async function baixarPdf(caminho: string, nomeArquivo: string, erroPadrao: string) {
  const res = await fetch(`/api${caminho}`, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });

  if (res.headers.get(SESSAO_EXPIRADA)) {
    const aqui = window.location.pathname + window.location.search;
    window.location.assign(`/entrar?next=${encodeURIComponent(aqui)}`);
    return;
  }

  if (!res.ok) {
    let msg = erroPadrao;
    try {
      const json = (await res.json()) as { error?: string; message?: string };
      const texto = json?.error ?? json?.message;
      if (typeof texto === 'string' && texto) msg = texto;
    } catch {
      // ignora erro de parse
    }
    throw new Error(msg);
  }

  salvarBlobPdf(await res.blob(), nomeArquivo);
}
