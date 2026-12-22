import 'server-only';
import { apiServer, SSR_VITRINE_TIMEOUT_MS } from './server';
import { MARCA_PADRAO } from './marca-padrao';
import { resolverTextosLoja, type TextosLoja } from './textos-loja';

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
  /**
   * Já com o padrão aplicado. Sem nome no painel, tudo é o da Social; com
   * nome, o que faltar fica neutro (nunca o slogan ou o telefone da Social).
   */
  nome: string;
  slogan: string;
  descricao: string;
  /** `#RRGGBB`. */
  corPrimaria: string;
  corEscura: string;
  /** Vazio = some do rodapé. */
  telefone: string;
  /** Texto do rodapé: a descrição do painel ou o padrão. */
  sobre: string;
  /**
   * A instância tem nome próprio no painel. Sem ele é a original (Social), que
   * mantém logo, fotos e ícones dela; com ele, nada disso aparece.
   */
  propria: boolean;
  /** Textos de venda (banner, login, topo, faixa): ver `textos-loja.ts`. */
  textos: TextosLoja;
  /**
   * Recursos liberados na licença da instância. Ausente = ligado: a API corta
   * de todo jeito, a loja só evita mostrar o que daria erro.
   */
  recursos: Record<string, boolean>;
};

export type MarcaApi = {
  nome: string | null;
  slogan: string | null;
  descricao: string | null;
  cor_primaria: string | null;
  cor_escura: string | null;
  telefone?: string | null;
  chamada?: string | null;
  chamada_texto?: string | null;
  aviso_topo?: string | null;
  atendimento?: string | null;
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
      recursos?: Record<string, boolean> | null;
    }>('/settings', { timeoutMs: SSR_VITRINE_TIMEOUT_MS });
    return {
      logoUrl: comVersao(dados.logo),
      logoRodapeUrl: comVersao(dados.logo_rodape_efetivo),
      ...resolverMarca(dados.marca),
      recursos: dados.recursos ?? {},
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
      propria: false,
      textos: resolverTextosLoja(null, null),
      recursos: {},
    };
  }
}

/** Aplica os padrões (ver `Marca.nome`). Exportada para teste. */
export function resolverMarca(m: MarcaApi | null | undefined) {
  const propria = m?.nome || null;
  const p = MARCA_PADRAO;
  const descricao = m?.descricao || (propria ? `Catálogo B2B da ${propria}.` : p.descricao);
  return {
    nome: propria ?? p.nome,
    slogan: m?.slogan || (propria ? '' : p.slogan),
    descricao,
    corPrimaria: m?.cor_primaria || p.corPrimaria,
    corEscura: m?.cor_escura || p.corEscura,
    telefone: m?.telefone || (propria ? '' : p.telefone),
    sobre: m?.descricao || (propria ? descricao : p.sobre),
    propria: Boolean(propria),
    textos: resolverTextosLoja(propria, m),
  };
}

/** A versão muda a cada upload e serve de cache-buster no browser. */
function comVersao(arquivo: ArquivoConfig): string | null {
  return arquivo ? `${arquivo.url}?v=${arquivo.versao}` : null;
}
