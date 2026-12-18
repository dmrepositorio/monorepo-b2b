/**
 * Grupo de autorização do Sankhya (GRUPOAUTOR): no parceiro (TGFPAR, aba
 * Crédito) e na negociação (TGFTPV, aba Características).
 *
 * É a regra do ERP ao gravar pedido ou nota (VerificacoesBasicas, erro
 * CORE_E01861 "Tipo de negociação não autorizado para este cliente! Ver
 * Grupo autorização."):
 *
 *   (grpPARC == null && grpTPV != null) ||
 *   (grpPARC != null && grpTPV != null && grpPARC.indexOf(grpTPV) < 0)
 *
 * Ou seja: negociação sem grupo vale para todos; com grupo, o texto do grupo
 * do parceiro precisa CONTER o da negociação (maiúsculas e minúsculas
 * contam); parceiro sem grupo não usa negociação com grupo. A vírgula da
 * ajuda ("V,C") funciona porque "V" está contido no texto.
 *
 * Comprovado no sandbox (cópia da Social) gravando pedidos pelo
 * `POST /v1/vendas/pedidos`: 121 "VC" aceita "V" (TPV 42), "C" (67) e sem
 * grupo (23), recusa "U" (563) e "T" (339); 24271 "UV" aceita "U" e recusa
 * "C"; 25037 "vc" recusa "V"; parceiro sem grupo recusa "V".
 */
export function negociacaoAutorizada(
  grupoParceiro: string | null | undefined,
  grupoNegociacao: string | null | undefined,
): boolean {
  const negociacao = vazioComoNulo(grupoNegociacao);
  if (negociacao === null) return true;
  const parceiro = vazioComoNulo(grupoParceiro);
  return parceiro !== null && parceiro.includes(negociacao);
}

/** Como o `StringUtils.getEmptyAsNull` do ERP: só espaços vira null; o resto fica igual. */
function vazioComoNulo(v: string | null | undefined): string | null {
  return v == null || v.trim() === '' ? null : v;
}
