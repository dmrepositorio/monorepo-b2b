import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateOrcamentoItemDto {
  @Type(() => Number)
  @IsInt({ message: 'Produto inválido' })
  @Min(1, { message: 'Produto inválido' })
  codprod!: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'Quantidade inválida' })
  @Min(0.01, { message: 'Quantidade deve ser maior que zero' })
  quantidade!: number;

  @IsOptional()
  @IsString({ message: 'Unidade inválida' })
  @MaxLength(6, { message: 'Unidade inválida' })
  codvol?: string;

  /**
   * Preço unitário de referência da tela (fallback só para quem pode ajustar
   * preço quando o ERP não devolve preço).
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Valor unitário inválido' })
  @Min(0, { message: 'Valor unitário inválido' })
  valor_unitario?: number;

  /** Preço unitário ajustado pelo vendedor na unidade do item. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'Preço inválido' })
  @Min(0.01, { message: 'Preço inválido' })
  preco_ajustado?: number;
}

export class CreateOrcamentoDto {
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc!: number;

  @Type(() => Number)
  @IsInt({ message: 'Empresa inválida' })
  @Min(1, { message: 'Empresa inválida' })
  codemp!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Negociação inválida' })
  @Min(1, { message: 'Negociação inválida' })
  codtipvenda?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Transportadora inválida' })
  @Min(1, { message: 'Transportadora inválida' })
  codparctransp?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Endereço de entrega inválido' })
  @Min(1, { message: 'Endereço de entrega inválido' })
  codcontato_entrega?: number;

  @IsOptional()
  @IsIn(['C', 'F', 'S', 'R'], { message: 'Tipo de frete inválido' })
  ciffob?: 'C' | 'F' | 'S' | 'R';

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Valor do frete inválido' })
  @Min(0, { message: 'Valor do frete inválido' })
  vlrfrete?: number;

  @IsOptional()
  @IsString({ message: 'Observação inválida' })
  @MaxLength(3900, { message: 'Observação com até 3900 caracteres' })
  observacao?: string;

  @IsArray()
  @ArrayNotEmpty({ message: 'Informe ao menos um item' })
  @ValidateNested({ each: true })
  @Type(() => CreateOrcamentoItemDto)
  itens!: CreateOrcamentoItemDto[];
}

export class ListOrcamentosDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  customer_id?: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  busca?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;
}
