import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  NotEquals,
} from 'class-validator';
import type { MeioPagamentoMercadoPago } from '../../settings/settings.catalog';

/**
 * Payload aceito para iniciar um pagamento no Mercado Pago sobre um pedido
 * já criado em rascunho no ERP (`nunota`).
 *
 * - Valor e pagador NUNCA vêm do cliente (lidos do ERP e da sessão).
 * - Para cartão, aceita SOMENTE `token`, `payment_method_id`, `issuer_id` e
 *   `installments` (D6 — dados brutos de cartão são bloqueados antes pelo
 *   `PciCardDataGuard`).
 */
export class CriarPagamentoMercadoPagoDto {
  /** Positivo para pedido real no ERP; negativo (sequence) para pedido de teste (T5). */
  @Type(() => Number)
  @IsInt({ message: 'Pedido inválido' })
  @NotEquals(0, { message: 'Pedido inválido' })
  nunota!: number;

  @IsIn(['cartao', 'pix', 'boleto'], {
    message: 'Meio de pagamento inválido',
  })
  metodo!: MeioPagamentoMercadoPago;

  /** Token gerado no cliente pelo Secure Fields do Mercado Pago (somente cartão). */
  @IsOptional()
  @IsString({ message: 'Token do cartão inválido' })
  @MaxLength(200, { message: 'Token do cartão inválido' })
  token?: string;

  /** Bandeira / método no Mercado Pago (ex.: visa, master, elo — somente cartão). */
  @IsOptional()
  @IsString({ message: 'Método de pagamento do cartão inválido' })
  @MaxLength(50, { message: 'Método de pagamento do cartão inválido' })
  payment_method_id?: string;

  /** Emissor do cartão retornado pela tokenização (opcional). */
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === null || value === ''
      ? undefined
      : String(value).trim(),
  )
  @IsString({ message: 'Emissor do cartão inválido' })
  @MaxLength(50, { message: 'Emissor do cartão inválido' })
  issuer_id?: string;

  /** Número de parcelas do cartão (padrão Mercado Pago; default 1). */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Parcelas inválidas' })
  @Min(1, { message: 'Informe ao menos 1 parcela' })
  @Max(24, { message: 'Número de parcelas inválido' })
  installments?: number;
}
