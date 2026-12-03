import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios, { AxiosError, AxiosInstance } from 'axios';

export type MercadoPagoPayerPayload = {
  email: string;
  first_name: string;
  last_name: string;
  entity_type?: 'individual' | 'association';
  identification: {
    type: 'CNPJ';
    number: string;
  };
  address?: {
    zip_code: string;
    street_name: string;
    street_number: string;
    neighborhood: string;
    city: string;
    federal_unit: string;
  };
};

export type MercadoPagoCreatePaymentPayload = {
  transaction_amount: number;
  description: string;
  external_reference: string;
  payment_method_id: string;
  payer: MercadoPagoPayerPayload;
  token?: string;
  issuer_id?: string;
  installments?: number;
  notification_url?: string;
};

export type MercadoPagoPaymentResponse = {
  id: number | string;
  status: string;
  status_detail?: string | null;
  payment_method_id?: string | null;
  payment_type_id?: string | null;
  issuer_id?: string | number | null;
  installments?: number | null;
  transaction_amount?: number | null;
  external_reference?: string | null;
  date_created?: string | null;
  date_approved?: string | null;
  date_of_expiration?: string | null;
  date_last_updated?: string | null;
  point_of_interaction?: {
    transaction_data?: {
      qr_code?: string | null;
      qr_code_base64?: string | null;
      ticket_url?: string | null;
    } | null;
  } | null;
  transaction_details?: {
    external_resource_url?: string | null;
    digitable_line?: string | null;
  } | null;
  barcode?: {
    content?: string | null;
  } | null;
};

/**
 * Extrai apenas campos seguros da resposta do Mercado Pago para persistência
 * local — nunca grava dados sensíveis nem credenciais.
 */
export function sanitizarRespostaMercadoPago(
  resp: MercadoPagoPaymentResponse,
): Record<string, unknown> {
  return {
    id: resp.id != null ? String(resp.id) : null,
    status: resp.status ?? null,
    status_detail: resp.status_detail ?? null,
    payment_method_id: resp.payment_method_id ?? null,
    payment_type_id: resp.payment_type_id ?? null,
    installments: resp.installments ?? null,
    transaction_amount: resp.transaction_amount ?? null,
    external_reference: resp.external_reference ?? null,
    date_created: resp.date_created ?? null,
    date_approved: resp.date_approved ?? null,
    date_of_expiration: resp.date_of_expiration ?? null,
    date_last_updated: resp.date_last_updated ?? null,
  };
}

/**
 * Cliente HTTP dedicado à API REST do Mercado Pago (`/v1/payments`).
 *
 * Nunca loga `accessToken`, `token` de cartão nem cabeçalhos de autorização.
 */
@Injectable()
export class MercadoPagoClient {
  private readonly logger = new Logger(MercadoPagoClient.name);
  private readonly http: AxiosInstance;

  constructor() {
    const baseURL = (
      process.env.MERCADOPAGO_API_BASE_URL?.trim() || 'https://api.mercadopago.com'
    ).replace(/\/+$/, '');

    this.http = axios.create({
      baseURL,
      timeout: 20_000,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    });
  }

  async criarPagamento(params: {
    accessToken: string;
    idempotencyKey: string;
    payload: MercadoPagoCreatePaymentPayload;
  }): Promise<MercadoPagoPaymentResponse> {
    try {
      const { data } = await this.http.post<MercadoPagoPaymentResponse>(
        '/v1/payments',
        params.payload,
        {
          headers: {
            Authorization: `Bearer ${params.accessToken}`,
            'X-Idempotency-Key': params.idempotencyKey,
          },
        },
      );
      return data;
    } catch (erro) {
      this.tratarErro(erro, 'criar pagamento');
    }
  }

  async consultarPagamento(params: {
    accessToken: string;
    mpPaymentId: string;
  }): Promise<MercadoPagoPaymentResponse> {
    try {
      const { data } = await this.http.get<MercadoPagoPaymentResponse>(
        `/v1/payments/${encodeURIComponent(params.mpPaymentId)}`,
        {
          headers: {
            Authorization: `Bearer ${params.accessToken}`,
          },
        },
      );
      return data;
    } catch (erro) {
      this.tratarErro(erro, 'consultar pagamento');
    }
  }

  /**
   * F5: Consulta pagamentos existentes no Mercado Pago por `external_reference`
   * (NUNOTA) antes de reenviar cobrança após timeout/erro de rede.
   */
  async buscarPagamentosPorReferencia(params: {
    accessToken: string;
    externalReference: string;
  }): Promise<MercadoPagoPaymentResponse[]> {
    try {
      const { data } = await this.http.get<{
        results?: MercadoPagoPaymentResponse[];
      }>('/v1/payments/search', {
        params: {
          external_reference: params.externalReference,
          sort: 'date_created',
          criteria: 'desc',
        },
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
        },
      });
      return Array.isArray(data?.results) ? data.results : [];
    } catch (erro) {
      this.tratarErro(erro, 'buscar pagamentos por referência');
    }
  }

  private tratarErro(erro: unknown, operacao: string): never {
    const ax = erro as AxiosError<{
      message?: string;
      cause?: Array<{ code?: string | number; description?: string }>;
    }>;
    const status = ax?.response?.status;

    if (status === 404) {
      this.logger.warn(`Mercado Pago (${operacao}): pagamento não encontrado (404).`);
      throw new NotFoundException('Pagamento não encontrado no Mercado Pago.');
    }

    if (status === 401 || status === 403) {
      this.logger.error(
        `Mercado Pago (${operacao}): credenciais recusadas pelo gateway (${status}).`,
      );
      throw new ServiceUnavailableException(
        'Não foi possível autenticar no Mercado Pago. Verifique as configurações de pagamento.',
      );
    }

    if (status && status >= 400 && status < 500) {
      const body = ax.response?.data;
      const causa = body?.cause?.[0];
      const detalhe =
        (typeof causa?.description === 'string' && causa.description.trim()) ||
        (typeof body?.message === 'string' && body.message.trim()) ||
        'Os dados do pagamento foram recusados pelo Mercado Pago.';

      this.logger.warn(
        `Mercado Pago (${operacao}): recusa HTTP ${status} (code=${causa?.code ?? 'n/a'}).`,
      );
      throw new BadRequestException(`Mercado Pago: ${detalhe}`);
    }

    this.logger.error(
      `Mercado Pago (${operacao}): falha de comunicação (status=${status ?? 'rede'}).`,
    );
    throw new ServiceUnavailableException(
      'Mercado Pago temporariamente indisponível. Tente novamente em instantes.',
    );
  }
}
