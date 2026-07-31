import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** As regiões do formulário, na mesma ordem e grafia. */
export const REGIOES = [
  'CENTRO OESTE GOIANO',
  'ENTORNO DF',
  'NORDESTE GOIANO',
  'NORTE GOIANO',
  'CENTRO NORTE GOIANO',
  'OESTE GOIANO',
  'SUL GOIANO',
  'ENTORNO DE GOIÁS',
  'SUDESTE GOIANO',
] as const;

export const TIPOS_CADASTRO = ['novo', 'inativo', 'ativo'] as const;

/**
 * O corpo chega como multipart (as fotos vêm junto), então todo valor é
 * string. Daí os @Type/@Transform: sem eles o `seller_code` chegaria como
 * "12" e o `contrato_social` como "true".
 */
const paraBooleano = ({ value }: { value: unknown }) => {
  if (typeof value === 'boolean') return value;

  const texto = String(value ?? '').trim().toLowerCase();

  if (['true', '1', 'sim'].includes(texto)) return true;
  if (['false', '0', 'nao', 'não'].includes(texto)) return false;

  // Deixa passar cru para o IsBoolean recusar com a mensagem certa.
  return value;
};

const aparar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateVisitRegistrationDto {
  @ApiProperty({ description: 'CODVEND do vendedor logado.' })
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  seller_code!: number;

  @ApiProperty({ description: 'Nome do vendedor logado.', maxLength: 120 })
  @Transform(aparar)
  @IsString({ message: 'Informe o vendedor' })
  @IsNotEmpty({ message: 'Informe o vendedor' })
  @MaxLength(120, { message: 'Vendedor deve ter no máximo 120 caracteres' })
  seller_name!: string;

  @ApiProperty({ maxLength: 30 })
  @Transform(aparar)
  @IsString({ message: 'Informe o código do cliente' })
  @IsNotEmpty({ message: 'Informe o código do cliente' })
  @MaxLength(30, { message: 'Código do cliente deve ter no máximo 30 caracteres' })
  codigo_cliente!: string;

  @ApiProperty({ enum: REGIOES })
  @Transform(aparar)
  @IsIn(REGIOES, { message: 'Selecione a região destinada' })
  regiao!: string;

  @ApiProperty({ maxLength: 80 })
  @Transform(aparar)
  @IsString({ message: 'Informe a cidade' })
  @IsNotEmpty({ message: 'Informe a cidade' })
  @MaxLength(80, { message: 'Cidade deve ter no máximo 80 caracteres' })
  cidade!: string;

  @ApiProperty({ description: 'Com ou sem máscara — é guardado só com dígitos.' })
  @Transform(aparar)
  @IsString({ message: 'Informe o CNPJ' })
  @IsNotEmpty({ message: 'Informe o CNPJ' })
  cnpj!: string;

  @ApiProperty({ maxLength: 20 })
  @Transform(aparar)
  @IsString({ message: 'Informe o telefone fixo' })
  @IsNotEmpty({ message: 'Informe o telefone fixo' })
  @MaxLength(20, { message: 'Telefone fixo deve ter no máximo 20 caracteres' })
  telefone_fixo!: string;

  @ApiProperty({ maxLength: 20 })
  @Transform(aparar)
  @IsString({ message: 'Informe o celular' })
  @IsNotEmpty({ message: 'Informe o celular' })
  @MaxLength(20, { message: 'Celular deve ter no máximo 20 caracteres' })
  celular!: string;

  @ApiProperty({ maxLength: 120 })
  @Transform(aparar)
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(120, { message: 'E-mail deve ter no máximo 120 caracteres' })
  email!: string;

  @ApiProperty({ maxLength: 120 })
  @Transform(aparar)
  @IsString({ message: 'Informe o responsável financeiro' })
  @IsNotEmpty({ message: 'Informe o responsável financeiro' })
  @MaxLength(120, {
    message: 'Responsável financeiro deve ter no máximo 120 caracteres',
  })
  responsavel_financeiro!: string;

  @ApiProperty({ enum: TIPOS_CADASTRO })
  @Transform(aparar)
  @IsIn(TIPOS_CADASTRO, { message: 'Selecione o tipo de cadastro' })
  tipo_cadastro!: string;

  @ApiProperty({ description: 'Contrato Social / Req. Empresarial.' })
  @Transform(paraBooleano)
  @IsBoolean({ message: 'Informe se tem contrato social' })
  contrato_social!: boolean;

  @ApiProperty({ maxLength: 1000 })
  @Transform(aparar)
  @IsString({ message: 'Informe as observações' })
  @IsNotEmpty({ message: 'Informe as observações' })
  @MaxLength(1000, { message: 'Observações devem ter no máximo 1000 caracteres' })
  observacoes!: string;
}

export class ListVisitRegistrationsDto {
  @ApiProperty({ description: 'CODVEND do vendedor.' })
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  seller_code!: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}
