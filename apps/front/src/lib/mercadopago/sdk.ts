/**
 * Loader sob demanda e tipagem do MercadoPago.js v2 (Core Methods / Secure Fields).
 *
 * Referência oficial (PT-BR):
 * https://www.mercadopago.com.br/developers/pt/docs/checkout-api/integration-configuration/card/integrate-via-core-methods
 *
 * O script só é inserido no DOM quando o cliente chega na etapa de pagamento e
 * seleciona cartão — nunca no layout global.
 */

export const MERCADOPAGO_SDK_URL = 'https://sdk.mercadopago.com/js/v2';

export type MercadoPagoFieldType = 'cardNumber' | 'expirationDate' | 'securityCode';

export type MercadoPagoFieldStyle = Record<string, string>;

export type MercadoPagoFieldOptions = {
  placeholder?: string;
  style?: MercadoPagoFieldStyle;
  length?: number;
};

export type MercadoPagoBinChangeData = {
  bin?: string;
};

export type MercadoPagoFieldValidityData = {
  errorMessages?: Array<{ message?: string; cause?: string }>;
};

export type MercadoPagoSecureField = {
  mount: (containerId: string) => MercadoPagoSecureField;
  unmount: () => void;
  update?: (settings: Record<string, unknown>) => void;
  on: (
    event: string,
    callback: (data: MercadoPagoBinChangeData & MercadoPagoFieldValidityData) => void,
  ) => void;
};

export type MercadoPagoPaymentMethod = {
  id: string;
  name?: string;
  payment_type_id?: string;
  additional_info_needed?: string[];
  issuer?: { id?: string | number; name?: string };
  settings?: Array<{
    security_code?: { length?: number; card_location?: string };
  }>;
};

export type MercadoPagoIssuer = {
  id: string | number;
  name: string;
};

export type MercadoPagoPayerCost = {
  installments: number;
  recommended_message?: string;
  installment_amount?: number;
  total_amount?: number;
};

export type MercadoPagoInstallmentResponse = {
  payment_method_id?: string;
  payment_type_id?: string;
  issuer?: { id?: string | number; name?: string };
  payer_costs?: MercadoPagoPayerCost[];
};

export type MercadoPagoIdentificationType = {
  id: string;
  name: string;
  min_length?: number;
  max_length?: number;
};

export type MercadoPagoCreateTokenParams = {
  cardholderName: string;
  identificationType?: string;
  identificationNumber?: string;
};

export type MercadoPagoInstance = {
  fields: {
    create: (
      type: MercadoPagoFieldType,
      options?: MercadoPagoFieldOptions,
    ) => MercadoPagoSecureField;
    createCardToken: (
      params: MercadoPagoCreateTokenParams,
    ) => Promise<{ id: string }>;
  };
  getPaymentMethods: (params: {
    bin: string;
  }) => Promise<{ results: MercadoPagoPaymentMethod[] }>;
  getIssuers: (params: {
    paymentMethodId: string;
    bin: string;
  }) => Promise<MercadoPagoIssuer[]>;
  getInstallments: (params: {
    amount: string;
    bin: string;
    paymentTypeId?: string;
  }) => Promise<MercadoPagoInstallmentResponse[]>;
  getIdentificationTypes: () => Promise<MercadoPagoIdentificationType[]>;
};

export type MercadoPagoConstructor = new (
  publicKey: string,
  options?: { locale?: string },
) => MercadoPagoInstance;

declare global {
  interface Window {
    MercadoPago?: MercadoPagoConstructor;
  }
}

let sdkPromise: Promise<MercadoPagoConstructor> | null = null;

/**
 * Carrega `https://sdk.mercadopago.com/js/v2` uma única vez sob demanda.
 * Se falhar por erro de rede, limpa o cache para permitir nova tentativa.
 */
export function carregarMercadoPagoSdk(): Promise<MercadoPagoConstructor> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Mercado Pago disponível apenas no navegador.'));
  }

  if (window.MercadoPago) {
    return Promise.resolve(window.MercadoPago);
  }

  if (sdkPromise) {
    return sdkPromise;
  }

  sdkPromise = new Promise<MercadoPagoConstructor>((resolve, reject) => {
    const existente = document.querySelector<HTMLScriptElement>(
      `script[src="${MERCADOPAGO_SDK_URL}"]`,
    );

    const finalizar = () => {
      if (window.MercadoPago) {
        resolve(window.MercadoPago);
      } else {
        sdkPromise = null;
        reject(new Error('Não foi possível iniciar o pagamento com cartão.'));
      }
    };

    const falhar = () => {
      sdkPromise = null;
      reject(
        new Error(
          'Não foi possível carregar os campos de cartão. Verifique sua conexão e tente novamente.',
        ),
      );
    };

    if (existente) {
      existente.addEventListener('load', finalizar, { once: true });
      existente.addEventListener('error', falhar, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = MERCADOPAGO_SDK_URL;
    script.async = true;
    script.addEventListener('load', finalizar, { once: true });
    script.addEventListener('error', falhar, { once: true });
    document.head.appendChild(script);
  });

  return sdkPromise;
}

/** Reseta o cache do loader (usado apenas em testes automatizados). */
export function _resetarLoaderMercadoPagoParaTeste() {
  sdkPromise = null;
}

const MENSAGENS_RECUSA: Record<string, string> = {
  cc_rejected_bad_filled_card_number: 'Confira o número do cartão digitado.',
  cc_rejected_bad_filled_date: 'Confira a data de validade do cartão.',
  cc_rejected_bad_filled_other: 'Confira os dados informados no cartão.',
  cc_rejected_bad_filled_security_code: 'Confira o código de segurança (CVV) do cartão.',
  cc_rejected_blacklist: 'Não foi possível aprovar este cartão. Tente outro cartão.',
  cc_rejected_call_for_authorize:
    'A operadora não autorizou o pagamento. Entre em contato com seu banco ou tente outro cartão.',
  cc_rejected_card_disabled:
    'Este cartão está inativo. Ative junto ao banco ou tente outro cartão.',
  cc_rejected_card_error: 'Não foi possível processar o cartão. Tente novamente.',
  cc_rejected_duplicated_payment:
    'Já existe um pagamento igual recente. Aguarde alguns instantes antes de tentar novamente.',
  cc_rejected_high_risk:
    'Pagamento não aprovado pela análise de segurança. Tente outro cartão ou escolha Pix/boleto.',
  cc_rejected_insufficient_amount: 'Saldo ou limite insuficiente no cartão.',
  cc_rejected_invalid_installments:
    'O número de parcelas escolhido não é aceito por este cartão.',
  cc_rejected_max_attempts:
    'Limite de tentativas atingido neste cartão. Tente outro cartão ou outro meio de pagamento.',
  cc_rejected_other_reason:
    'A operadora não aprovou o pagamento. Tente novamente ou use outro cartão.',
};

/** Traduz `status_detail` do Mercado Pago para português amigável sem jargão técnico. */
export function mensagemRecusaMercadoPago(statusDetail: string | null | undefined): string {
  if (statusDetail && MENSAGENS_RECUSA[statusDetail]) {
    return MENSAGENS_RECUSA[statusDetail];
  }
  return 'Pagamento recusado. Confira os dados do cartão ou tente outro meio de pagamento.';
}

/** Valida URL externa antes de colocar em `<a href>` (evita `javascript:` etc.). */
export function urlExternaSegura(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/** Formata data/hora ISO em `pt-BR` sem expor erros se o formato vier inesperado. */
export function formatarDataHoraBr(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Formata data (YYYY-MM-DD ou ISO) em `pt-BR`. */
export function formatarDataBr(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return valor;
  return d.toLocaleDateString('pt-BR');
}

const STATUS_PENDENTES = new Set([
  'pending',
  'in_process',
  'authorized',
  'in_mediation',
  'creating',
]);

const STATUS_RECUSADOS = new Set(['rejected', 'failed']);
const STATUS_ESTORNADOS = new Set(['refunded', 'charged_back']);

export function ehStatusAprovado(status: string | null | undefined): boolean {
  return (status ?? '').toLowerCase() === 'approved';
}

export function ehStatusPendente(status: string | null | undefined): boolean {
  return STATUS_PENDENTES.has((status ?? '').toLowerCase());
}

export function ehStatusRecusado(status: string | null | undefined): boolean {
  return STATUS_RECUSADOS.has((status ?? '').toLowerCase());
}

export function ehStatusExpirado(status: string | null | undefined): boolean {
  return (status ?? '').toLowerCase() === 'expired';
}

export function ehStatusCancelado(status: string | null | undefined): boolean {
  return (status ?? '').toLowerCase() === 'cancelled';
}

export function ehStatusEstornado(status: string | null | undefined): boolean {
  return STATUS_ESTORNADOS.has((status ?? '').toLowerCase());
}

export function ehStatusTerminal(status: string | null | undefined): boolean {
  return (
    ehStatusAprovado(status) ||
    ehStatusRecusado(status) ||
    ehStatusExpirado(status) ||
    ehStatusCancelado(status) ||
    ehStatusEstornado(status)
  );
}

/** Traduz o status nativo do Mercado Pago (PR #93) para texto em português. */
export function rotuloStatusMercadoPago(status: string | null | undefined): string {
  const s = (status ?? '').toLowerCase();
  if (s === 'approved') return 'Pagamento aprovado';
  if (s === 'in_process' || s === 'authorized') return 'Pagamento em análise';
  if (s === 'pending' || s === 'creating' || s === 'in_mediation') {
    return 'Aguardando pagamento';
  }
  if (s === 'rejected' || s === 'failed') return 'Pagamento recusado';
  if (s === 'expired') return 'Pagamento expirado';
  if (s === 'cancelled') return 'Pagamento cancelado';
  if (s === 'refunded' || s === 'charged_back') return 'Pagamento estornado';
  return 'Aguardando pagamento';
}
