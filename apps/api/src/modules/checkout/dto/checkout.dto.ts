import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateCheckoutDto {
  @ApiProperty({ description: 'Código do cliente (CODPARC).' })
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc!: number;

  @ApiPropertyOptional({
    description: 'Código do vendedor (CODVEND). Ignorado para vendedor comum (sai da sessão).',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  codvend?: number;

  @ApiPropertyOptional({ description: 'Data/hora do check-out (ISO 8601). Ausente = agora.' })
  @IsOptional()
  @IsISO8601({}, { message: 'Data inválida' })
  registrado_em?: string;

  @ApiPropertyOptional({
    maxLength: 1000,
    description: 'Relato livre do vendedor ao sair do cliente (até 1.000 caracteres).',
  })
  @IsOptional()
  @IsString({ message: 'Observação inválida' })
  @MaxLength(1000, { message: 'Observação deve ter no máximo 1.000 caracteres' })
  observacao?: string;
}
