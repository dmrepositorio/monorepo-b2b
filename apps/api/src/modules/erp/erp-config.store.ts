/**
 * Conexão com o ERP (Sankhya) e empresa padrão em vigor.
 *
 * Fica num módulo simples, e não só num serviço do Nest, porque quem lê está
 * em lugares sem injeção: o SankhyaService monta a URL de cada chamada, e
 * funções soltas do login e do acesso pedem a empresa padrão.
 *
 * Regra de origem, a mesma do SMTP e do armazenamento: endereço gravado no
 * painel (Configurações → Integrações) manda na conexão inteira; sem ele, vale
 * o `.env` (API_SANKHYA_URL, SANKHYA_USERNAME, SANKHYA_PASSWORD). A empresa
 * padrão vale sozinha: painel, senão EMPRESA_PADRAO_CODEMP, senão 1.
 */

export type AmbienteErp = 'homologacao' | 'producao';

export type ConexaoErp = {
  url: string;
  usuario: string;
  senha: string;
  /** Null quando vem do `.env`, que não diz qual é. */
  ambiente: AmbienteErp | null;
};

type Painel = { conexao: ConexaoErp | null; codemp: number | null };

let painel: Painel = { conexao: null, codemp: null };
const ouvintes = new Set<() => void>();

/** Chamado ao carregar ou gravar pelo painel. Avisa só se a conexão mudou. */
export function definirErpPainel(novo: Painel): void {
  const antes = JSON.stringify(conexaoErp());
  painel = novo;
  if (JSON.stringify(conexaoErp()) !== antes) ouvintes.forEach((f) => f());
}

/** Avisa quando a conexão muda (o SankhyaService descarta a sessão). */
export function aoMudarConexaoErp(f: () => void): () => void {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

export function conexaoErp(): ConexaoErp & { origem: 'painel' | 'env' | null } {
  if (painel.conexao) return { ...painel.conexao, origem: 'painel' };

  const url = process.env.API_SANKHYA_URL ?? '';
  return {
    url,
    usuario: process.env.SANKHYA_USERNAME ?? '',
    senha: process.env.SANKHYA_PASSWORD ?? '',
    ambiente: null,
    origem: url ? 'env' : null,
  };
}

export function empresaPadraoErp(): number {
  if (painel.codemp) return painel.codemp;
  const n = Number(process.env.EMPRESA_PADRAO_CODEMP ?? 1);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

export function origemEmpresaPadrao(): 'painel' | 'env' | 'padrao' {
  if (painel.codemp) return 'painel';
  return process.env.EMPRESA_PADRAO_CODEMP ? 'env' : 'padrao';
}

/**
 * Aceita `http://servidor:porta`, `.../mge` ou `.../mge/service.sbr` e devolve
 * sempre `.../mge/service.sbr`. Mesmo formato do `b2b.sh sankhya`.
 */
export function normalizarUrlErp(entrada: string): string | null {
  const m = entrada
    .trim()
    .match(/^(https?:\/\/[A-Za-z0-9.-]+(?::\d+)?)(?:\/mge)?(?:\/service\.sbr)?\/*$/i);
  return m ? `${m[1]}/mge/service.sbr` : null;
}

/** Só para testes. */
export function _reiniciarErpParaTeste(): void {
  painel = { conexao: null, codemp: null };
  ouvintes.clear();
}
