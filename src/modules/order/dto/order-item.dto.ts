import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, Min } from 'class-validator';

/**
 * Nova quantidade de um item que já está no rascunho.
 *
 * Não tem produto nem preço de propósito: por esta via só se muda quantidade.
 * Incluir produto novo exige um preço que só o ERP sabe calcular, e o serviço
 * de alteração de item não aceita o `INFORMARPRECO` — então produto novo entra
 * por um reenvio com revisão maior. Veja `OrderService.alterarQuantidade`.
 */
export class SaveOrderItemDto {
  @Type(() => Number)
  @IsInt({ message: 'Sequência inválida' })
  @Min(1, { message: 'Sequência inválida' })
  sequencia!: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'Quantidade inválida' })
  @Min(0.01, { message: 'Quantidade deve ser maior que zero' })
  quantidade!: number;
}
