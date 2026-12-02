import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class SearchCustomersDto {
  @ApiProperty({ description: 'Código, CNPJ/CPF, nome fantasia, razão social ou cidade.' })
  @IsString()
  @IsNotEmpty({ message: 'Informe um termo de busca' })
  search!: string;

  /** Padrão 'S': só ativos. 'N' lista os inativos; 'todos', os dois. */
  @ApiPropertyOptional({ enum: ['S', 'N', 'todos'] })
  @IsOptional()
  @IsIn(['S', 'N', 'todos'], { message: 'Filtro de ativo inválido' })
  ativo?: FiltroAtivo;

  @ApiPropertyOptional({ minimum: 1, maximum: 500 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limite inválido' })
  @Min(1, { message: 'Limite inválido' })
  @Max(500, { message: 'Limite inválido' })
  limit?: number;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Página inválida' })
  @Min(1, { message: 'Página inválida' })
  pagina?: number;
}

export type FiltroAtivo = 'S' | 'N' | 'todos';
export type OrdemClientes = 'az' | 'za' | 'cod';

export class ListCustomersDto {
  @ApiPropertyOptional({
    description: 'Código, CNPJ/CPF, nome fantasia, razão social ou cidade.',
  })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: ['S', 'N', 'todos'] })
  @IsOptional()
  @IsIn(['S', 'N', 'todos'], { message: 'Filtro de ativo inválido' })
  ativo?: FiltroAtivo;

  @ApiPropertyOptional({ enum: ['F', 'J'] })
  @IsOptional()
  @IsIn(['F', 'J'], { message: 'Tipo de pessoa inválido' })
  tipo?: 'F' | 'J';

  @ApiPropertyOptional({ description: 'Somente clientes com e-mail cadastrado.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  com_email?: boolean;

  @ApiPropertyOptional({ enum: ['az', 'za', 'cod'] })
  @IsOptional()
  @IsIn(['az', 'za', 'cod'], { message: 'Ordenação inválida' })
  ordem?: OrdemClientes;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Página inválida' })
  @Min(1, { message: 'Página inválida' })
  pagina?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limite inválido' })
  @Min(1, { message: 'Limite inválido' })
  @Max(200, { message: 'Limite inválido' })
  limit?: number;
}

export class SellerCustomersDto {
  /** A carga do app pede a carteira inteira; a tela usa o padrão. */
  @ApiPropertyOptional({ maximum: 5000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limite inválido' })
  @Min(1, { message: 'Limite inválido' })
  limit?: number;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Página inválida' })
  @Min(1, { message: 'Página inválida' })
  pagina?: number;

  /** Padrão 'S' (a carga do app conta com isso). 'N' = inativos; 'todos'. */
  @ApiPropertyOptional({ enum: ['S', 'N', 'todos'] })
  @IsOptional()
  @IsIn(['S', 'N', 'todos'], { message: 'Filtro de ativo inválido' })
  ativo?: FiltroAtivo;

  /**
   * Quando true, restringe à carteira própria (CODVEND, CODASSESSOR ou
   * AD_PROMOTOR) sem expandir promotor para a base inteira.
   */
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  propria?: boolean;
}

export class CreateCustomerDto {
  @ApiProperty({ maxLength: 100 })
  @IsString()
  @IsNotEmpty({ message: 'O nome é obrigatório' })
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  corporate_name?: string;

  @ApiProperty({ description: 'CNPJ ou CPF, com ou sem máscara.' })
  @IsString()
  @IsNotEmpty({ message: 'O CNPJ/CPF é obrigatório' })
  document!: string;

  @ApiProperty({ enum: ['F', 'J'], description: 'F = física, J = jurídica' })
  @IsIn(['F', 'J'], { message: 'Tipo de pessoa deve ser F ou J' })
  person_type!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(80)
  email?: string;

  @ApiPropertyOptional({ maxLength: 13 })
  @IsOptional()
  @IsString()
  @MaxLength(13, { message: 'Telefone deve ter no máximo 13 dígitos' })
  phone?: string;

  @ApiProperty({ description: 'CEP com 8 dígitos.' })
  @IsString()
  @IsNotEmpty({ message: 'O CEP é obrigatório' })
  postal_code!: string;

  @ApiPropertyOptional({ maxLength: 6 })
  @IsOptional()
  @IsString()
  @MaxLength(6)
  address_number?: string;

  @ApiPropertyOptional({ maxLength: 70 })
  @IsOptional()
  @IsString()
  @MaxLength(70)
  complement?: string;

  @ApiPropertyOptional({
    maxLength: 200,
    description: 'Ponto de referência da entrega. Vai para o OBSERVACOES do parceiro.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reference?: string;

  @ApiPropertyOptional({
    maxLength: 16,
    description:
      'Inscrição estadual. Vazio vira ISENTO, que é como o ERP registra ' +
      'quem não tem — o gravador do Sankhya recusa o campo em branco.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(16, {
    message: 'Inscrição estadual deve ter no máximo 16 caracteres',
  })
  state_registration?: string;

  @ApiPropertyOptional({ description: 'CODVEND. Sem isso, entra sem vendedor.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  seller_id?: number;
}

/**
 * Alteração de cliente. Sem document/person_type de propósito: mexer em
 * CGC_CPF ou TIPPESSOA de parceiro com nota emitida dá problema fiscal.
 * Só os campos enviados são gravados.
 */
export class UpdateCustomerDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'O nome não pode ficar vazio' })
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  corporate_name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(80)
  email?: string;

  @ApiPropertyOptional({ maxLength: 13 })
  @IsOptional()
  @IsString()
  @MaxLength(13, { message: 'Telefone deve ter no máximo 13 dígitos' })
  phone?: string;

  @ApiPropertyOptional({ description: 'CEP com 8 dígitos.' })
  @IsOptional()
  @IsString()
  postal_code?: string;

  @ApiPropertyOptional({ maxLength: 6 })
  @IsOptional()
  @IsString()
  @MaxLength(6)
  address_number?: string;

  @ApiPropertyOptional({ maxLength: 70 })
  @IsOptional()
  @IsString()
  @MaxLength(70)
  complement?: string;

  @ApiPropertyOptional({
    maxLength: 200,
    description: 'Ponto de referência da entrega. Vai para o OBSERVACOES do parceiro.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reference?: string;

  @ApiPropertyOptional({
    description:
      'GPS do vendedor na frente do cliente ("Corrigir endereço" do check-in). Vai para LATITUDE/LONGITUDE do parceiro.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Latitude inválida' })
  @Min(-90, { message: 'Latitude inválida' })
  @Max(90, { message: 'Latitude inválida' })
  latitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Longitude inválida' })
  @Min(-180, { message: 'Longitude inválida' })
  @Max(180, { message: 'Longitude inválida' })
  longitude?: number;
}

/** Cliente que o vendedor passa a atender; nulo encerra o atendimento. */
export class AtenderClienteDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc?: number | null;
}

/** Endereço de entrega novo: o resto (rua, bairro, cidade) sai do CEP. */
export class CreateEnderecoEntregaDto {
  @ApiProperty({ description: 'CEP com 8 dígitos.' })
  @IsString()
  @IsNotEmpty({ message: 'O CEP é obrigatório' })
  cep!: string;

  @ApiProperty({ maxLength: 6 })
  @IsString()
  @IsNotEmpty({ message: 'O número é obrigatório' })
  @MaxLength(6)
  numero!: string;

  /** O complemento do contato (TGFCTT) tem 30 posições, quadra e lote inclusos. */
  @ApiPropertyOptional({ maxLength: 30 })
  @IsOptional()
  @IsString()
  @MaxLength(30, { message: 'Complemento com até 30 caracteres' })
  complemento?: string;

  /**
   * Quadra e lote. O ERP não tem campo para eles: vão no começo do
   * complemento, "QD 20 LT 05", como o cadastro já faz.
   */
  @ApiPropertyOptional({ maxLength: 6 })
  @IsOptional()
  @IsString()
  @MaxLength(6, { message: 'Quadra com até 6 caracteres' })
  quadra?: string;

  @ApiPropertyOptional({ maxLength: 6 })
  @IsOptional()
  @IsString()
  @MaxLength(6, { message: 'Lote com até 6 caracteres' })
  lote?: string;

  /** Cidade de entrega já escolhida: o CEP precisa ser dela. */
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cidade inválida' })
  @Min(1, { message: 'Cidade inválida' })
  codcid?: number;

  /** Como o endereço aparece na lista ("Filial Goiânia"). */
  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  descricao?: string;
}
