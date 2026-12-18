/**
 * Empresa padrão do ERP (CODEMP) em vigor.
 *
 * Fica num módulo simples, e não só num serviço do Nest, porque quem lê está
 * em lugares sem injeção: funções soltas do login, do acesso, do catálogo
 * público e do painel do Gateway pedem a empresa padrão.
 *
 * Regra de origem: painel (Configurações → Integrações), senão
 * EMPRESA_PADRAO_CODEMP do `.env`, senão 1.
 *
 * A conexão com o ERP é só pela API Gateway (ver erp-gateway/gateway-config.store).
 */

let codempPainel: number | null = null;

/** Chamado ao carregar ou gravar pelo painel. */
export function definirEmpresaPadraoPainel(codemp: number | null): void {
  codempPainel = codemp && Number.isInteger(codemp) && codemp > 0 ? codemp : null;
}

/** A empresa gravada no painel, ou null quando não há. */
export function empresaPadraoPainel(): number | null {
  return codempPainel;
}

export function empresaPadraoErp(): number {
  if (codempPainel) return codempPainel;
  const n = Number(process.env.EMPRESA_PADRAO_CODEMP ?? 1);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

/** Só para testes. */
export function _reiniciarErpParaTeste(): void {
  codempPainel = null;
}
