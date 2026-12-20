/**
 * Opções de entrega sem transportadora. Códigos negativos: nunca são
 * parceiro do ERP, e o app e a loja (que identificam a opção pelo `codparc`)
 * funcionam sem mudança. O pedido traduz (OrderService): retirada grava
 * CIF_FOB 'D' e nenhuma transportadora; a combinar grava sem frete e avisa
 * na observação.
 */
export const CODPARC_RETIRADA = -1;
export const CODPARC_A_COMBINAR = -2;
