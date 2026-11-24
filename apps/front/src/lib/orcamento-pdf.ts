import { SESSAO_EXPIRADA } from './api/session-cookie';

/** Baixa os bytes do PDF de orçamento pelo proxy autenticado do Next. */
export async function baixarOrcamentoPdfBlob(id: number): Promise<Blob> {
  const res = await fetch(`/api/orcamentos/${id}/pdf`, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });

  if (res.headers.get(SESSAO_EXPIRADA)) {
    const aqui = window.location.pathname + window.location.search;
    window.location.assign(`/entrar?next=${encodeURIComponent(aqui)}`);
  }

  if (!res.ok) {
    let msg = 'Não foi possível gerar o PDF do orçamento.';
    try {
      const json = (await res.json()) as { error?: string };
      if (typeof json?.error === 'string' && json.error) msg = json.error;
    } catch {
      // ignora erro de parse
    }
    throw new Error(msg);
  }

  return res.blob();
}

export function salvarBlobPdf(blob: Blob, nomeArquivo: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Baixa o PDF e tenta abrir o compartilhamento nativo do navegador/SO
 * (WhatsApp, e-mail etc. em celulares e navegadores compatíveis). Onde o
 * navegador não suporta compartilhar arquivos, dispara o download direto.
 */
export async function compartilharOuBaixarOrcamento(
  id: number,
  clienteNome?: string | null,
  apenasDownload = false,
): Promise<'shared' | 'downloaded'> {
  const blob = await baixarOrcamentoPdfBlob(id);
  const nomeArquivo = `orcamento-${id}.pdf`;

  if (!apenasDownload && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], nomeArquivo, { type: 'application/pdf' });
      const data: ShareData = {
        files: [file],
        title: `Orçamento #${id}`,
        text: clienteNome
          ? `Orçamento #${id} - ${clienteNome}`
          : `Orçamento #${id}`,
      };
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share(data);
        return 'shared';
      }
    } catch (err) {
      // Usuário fechou o menu de compartilhamento: não força download duplicado.
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'shared';
      }
      // Qualquer outra recusa do navegador cai no download normal.
    }
  }

  salvarBlobPdf(blob, nomeArquivo);
  return 'downloaded';
}
