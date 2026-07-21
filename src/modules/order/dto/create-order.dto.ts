import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateOrderItemDto {
  @Type(() => Number)
  @IsInt({ message: 'Produto inválido' })
  @Min(1, { message: 'Produto inválido' })
  codprod!: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'Quantidade inválida' })
  @Min(0.01, { message: 'Quantidade deve ser maior que zero' })
  quantidade!: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'Valor unitário inválido' })
  @Min(0, { message: 'Valor unitário inválido' })
  valor_unitario!: number;

  /**
   * Local de estoque de origem. Opcional: o app não tem como saber esse código
   * (cada produto fica num local diferente), então quando vem vazio o servidor
   * escolhe o local com mais saldo.
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Local de estoque inválido' })
  @Min(0, { message: 'Local de estoque inválido' })
  codlocal?: number;
}

export class CreateOrderDto {
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc!: number;

  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  codvend!: number;

  @Type(() => Number)
  @IsInt({ message: 'Empresa inválida' })
  @Min(1, { message: 'Empresa inválida' })
  codemp!: number;

  /** Tipo de negociação (prazo/forma de pagamento). */
  @Type(() => Number)
  @IsInt({ message: 'Negociação inválida' })
  @Min(1, { message: 'Negociação inválida' })
  codtipvenda!: number;

  /**
   * Tipo de frete. 'S' (por conta do emitente) em 801.328 dos pedidos reais
   * contra 3 em 'N', então é o padrão.
   *
   */
  @IsOptional()
  @IsIn(['S', 'N'], { message: 'Tipo de frete inválido' })
  tipfrete?: string;

  /**
   * Valor do frete. Gravado num segundo passo, fora do CACSP — veja o
   * comentário em OrderService.create.
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Valor do frete inválido' })
  @Min(0, { message: 'Valor do frete inválido' })
  vlrfrete?: number;

  @IsArray()
  @ArrayNotEmpty({ message: 'Informe ao menos um item' })
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  itens!: CreateOrderItemDto[];
}
