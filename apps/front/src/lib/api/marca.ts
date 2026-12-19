import 'server-only';
import { apiServer, SSR_VITRINE_TIMEOUT_MS } from './server';
import { MARCA_PADRAO } from './marca-padrao';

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
  /** Já com o padrão aplicado: nunca vazio. */
  nome: string;
  slogan: string;
  descricao: string;
  /** `#RRGGBB`. */
  corPrimaria: string;
  corEscura: string;
  telefone: string;
  /** Texto do rodapé: a descrição do painel ou o padrão. */
  sobre: string;
};

type MarcaApi = {
  nome: string | null;
  slogan: string | null;
  descricao: string | null;
  cor_primaria: string | null;
  cor_escura: string | null;
  telefone?: string | null;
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
      marca?: MarcaApi;
    }>('/settings', { timeoutMs: SSR_VITRINE_TIMEOUT_MS });
    const m = dados.marca;

    return {
      logoUrl: comVersao(dados.logo),
      logoRodapeUrl: comVersao(dados.logo_rodape_efetivo),
      nome: m?.nome || MARCA_PADRAO.nome,
      slogan: m?.slogan || MARCA_PADRAO.slogan,
      descricao: m?.descricao || MARCA_PADRAO.descricao,
      corPrimaria: m?.cor_primaria || MARCA_PADRAO.corPrimaria,
      corEscura: m?.cor_escura || MARCA_PADRAO.corEscura,
      telefone: m?.telefone || MARCA_PADRAO.telefone,
      sobre: m?.descricao || MARCA_PADRAO.sobre,
    };
  } catch {
    const { nome, slogan, descricao, corPrimaria, corEscura, telefone, sobre } =
      MARCA_PADRAO;
    return {
      logoUrl: null,
      logoRodapeUrl: null,
      nome,
      slogan,
      descricao,
      corPrimaria,
      corEscura,
      telefone,
      sobre,
    };
  }
}

/** A versão muda a cada upload e serve de cache-buster no browser. */
function comVersao(arquivo: ArquivoConfig): string | null {
  return arquivo ? `${arquivo.url}?v=${arquivo.versao}` : null;
}
