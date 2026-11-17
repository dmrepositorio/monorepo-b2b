import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateCheckinDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  codvend!: number;

  @ApiProperty({ description: 'GPS do aparelho no momento do check-in.' })
  @Type(() => Number)
  @IsNumber({}, { message: 'Latitude inválida' })
  @Min(-90, { message: 'Latitude inválida' })
  @Max(90, { message: 'Latitude inválida' })
  latitude!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber({}, { message: 'Longitude inválida' })
  @Min(-180, { message: 'Longitude inválida' })
  @Max(180, { message: 'Longitude inválida' })
  longitude!: number;

  /**
   * Quando o vendedor tocou em check-in, não quando a requisição chegou. Os
   * dois são diferentes: o check-in é feito sem sinal e sobe depois.
   */
  @ApiPropertyOptional({ description: 'ISO 8601. Ausente = agora.' })
  @IsOptional()
  @IsISO8601({}, { message: 'Data inválida' })
  registrado_em?: string;

  /** Obrigatória quando o GPS não bate com o endereço. */
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  justificativa?: string;
}
