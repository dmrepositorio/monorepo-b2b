/** Linha da view FRETE_SOCIAL do ERP (a do botão "Validar Frete Social"). */
export type FreteCalculado = {
  vlrfrete?: number | string | null;
  cif_fob?: string | null;
  descrfrete?: string | null;
};

export type PlanoFrete = {
  /** Campos do cabeçalho para o saveRecord; null quando a view não respondeu. */
  campos: Record<string, string | number> | null;
  /** Valor a somar na nota pelo CACSP; 0 = não soma nada. */
  somarNaNota: number;
};

/**
 * Decide o que gravar de frete no pedido.
 *
 * CIF ('C') é frete por conta da Social: o cliente não paga. O ERP grava esses
 * pedidos com VLRFRETE e AD_FRTCALC zerados (conferido em 26/11/2026: 2.598
 * pedidos CIF da TOP 1000 nos últimos 45 dias, nenhum com valor). Gravar o
 * valor da transportadora no cabeçalho fazia o pedido do B2B sair com frete
 * cobrado do cliente (pedido 4011477: CIF de R$ 375,24 somado no total).
 *
 * FOB ('F') é o cliente que paga: o valor entra na nota. Se a view não
 * responder, vale a estimativa da tela, para o pedido não sair sem frete.
 */
export function planejarFrete(
  frete: FreteCalculado | null,
  estimado?: number,
): PlanoFrete {
  if (!frete) {
    return { campos: null, somarNaNota: Number(estimado ?? 0) || 0 };
  }

  const valor = Number(frete.vlrfrete ?? 0) || 0;
  const cifFob = frete.cif_fob ?? null;
  const cif = cifFob === 'C';

  return {
    campos: {
      AD_FRTCALC: cif ? 0 : valor,
      ...(cifFob ? { CIF_FOB: cifFob } : {}),
      ...(frete.descrfrete ? { AD_DESCRCALCFRET: frete.descrfrete } : {}),
      ...(cif ? { VLRFRETE: 0 } : {}),
    },
    somarNaNota: cif ? 0 : valor,
  };
}
