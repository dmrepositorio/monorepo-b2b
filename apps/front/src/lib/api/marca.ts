import 'server-only';
import { apiServer, SSR_VITRINE_TIMEOUT_MS } from './server';

export type Marca = {
  /**
   * Logo do cabeçalho (fundo claro), ou null quando ninguém enviou um — aí o
   * layout desenha a marca padrão.
   *
   * Aponta para o proxy do próprio Next, que repassa para a API. A URL
   * assinada do MinIO expira em uma hora e não serviria dentro de página
   * renderizada no servidor.
   */
  logoUrl: string | null;
  /**
   * Logo do rodapé (fundo escuro). A API já resolve o fallback: vazio aqui
   * significa que nem o do rodapé nem o do cabeçalho foram enviados.
   */
  logoRodapeUrl: string | null;
};

type ArquivoConfig = { url: string; versao: number } | null;

/**
 * Marca configurada no painel.
 *
 * Falha aqui não pode derrubar a página: sem logo o site usa a marca padrão,
 * que é um estado válido, não um erro. Por isso o catch devolve nulo em vez de
 * propagar.
 */
export async function carregarMarca(): Promise<Marca> {
  try {
    const dados = await apiServer<{
      logo: ArquivoConfig;
      logo_rodape_efetivo: ArquivoConfig;
    }>('/settings', { timeoutMs: SSR_VITRINE_TIMEOUT_MS });

    return {
      logoUrl: comVersao(dados.logo),
      logoRodapeUrl: comVersao(dados.logo_rodape_efetivo),
    };
  } catch {
    return { logoUrl: null, logoRodapeUrl: null };
  }
}

/** A versão muda a cada upload e serve de cache-buster no browser. */
function comVersao(arquivo: ArquivoConfig): string | null {
  return arquivo ? `${arquivo.url}?v=${arquivo.versao}` : null;
}
