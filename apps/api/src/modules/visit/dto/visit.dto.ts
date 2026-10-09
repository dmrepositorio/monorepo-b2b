import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export const VISIT_STATUS = ['scheduled', 'done', 'canceled'] as const;

export class ListVisitsDto {
  @ApiProperty({ description: 'CODVEND do vendedor.' })
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  seller_id!: number;

  @ApiPropertyOptional({ enum: VISIT_STATUS })
  @IsOptional()
  @IsIn(VISIT_STATUS, { message: 'Situação inválida' })
  status?: string;
}

export class CreateVisitDto {
  @ApiProperty({ description: 'CODVEND do vendedor dono da agenda.' })
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  seller_id!: number;

  @ApiPropertyOptional({
    description:
      'CODPARC, quando a visita já é de um cliente cadastrado. ' +
      'Ausente = prospect.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc?: number;

  @ApiProperty({ maxLength: 100 })
  @IsString({ message: 'O nome do cliente é obrigatório' })
  @IsNotEmpty({ message: 'O nome do cliente é obrigatório' })
  @MaxLength(100, { message: 'O nome deve ter no máximo 100 caracteres' })
  customer_name!: string;

  @ApiPropertyOptional({ maxLength: 20 })
  @IsOptional()
  @IsString()
  @MaxLength(20, { message: 'Telefone deve ter no máximo 20 caracteres' })
  phone?: string;

  @ApiProperty({ description: 'Data e hora da visita, ISO 8601.' })
  @IsISO8601({}, { message: 'Data e hora inválidas' })
  scheduled_at!: string;

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string;
}

/** Só os campos enviados são alterados. */
export class UpdateVisitDto {
  @ApiPropertyOptional({
    description: 'Liga a visita a um cliente — é o prospect que virou cliente.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc?: number;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'O nome do cliente não pode ficar vazio' })
  @MaxLength(100)
  customer_name?: string;

  @ApiPropertyOptional({ maxLength: 20 })
  @IsOptional()
  @IsString()
  @MaxLength(20, { message: 'Telefone deve ter no máximo 20 caracteres' })
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601({}, { message: 'Data e hora inválidas' })
  scheduled_at?: string;

  @ApiPropertyOptional({ enum: VISIT_STATUS })
  @IsOptional()
  @IsIn(VISIT_STATUS, { message: 'Situação inválida' })
  status?: string;

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string;
}
