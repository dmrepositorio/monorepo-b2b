import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PERFIS, TODAS_PERMISSOES } from '../permissions.catalog';

const aparar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class AdminLoginDto {
  @ApiProperty()
  @Transform(aparar)
  @IsEmail({}, { message: 'E-mail inválido' })
  email!: string;

  @ApiProperty()
  @IsString({ message: 'Informe a senha' })
  @IsNotEmpty({ message: 'Informe a senha' })
  password!: string;
}

export class CreateAdminUserDto {
  @ApiProperty({ maxLength: 255 })
  @Transform(aparar)
  @IsString({ message: 'Informe o nome' })
  @IsNotEmpty({ message: 'Informe o nome' })
  @MaxLength(255, { message: 'Nome deve ter no máximo 255 caracteres' })
  name!: string;

  @ApiProperty()
  @Transform(aparar)
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(255, { message: 'E-mail deve ter no máximo 255 caracteres' })
  email!: string;

  @ApiProperty({ enum: PERFIS })
  @Transform(aparar)
  @IsIn(PERFIS, { message: 'Selecione o perfil' })
  role!: string;

  // 8 é o mínimo que não é constrangedor de digitar num celular e já tira as
  // senhas de dicionário curta. Quem entra no painel manda em permissão de
  // todo mundo, então não vale aceitar menos.
  @ApiProperty({ minLength: 8 })
  @IsString({ message: 'Informe a senha' })
  @MinLength(8, { message: 'A senha precisa de ao menos 8 caracteres' })
  password!: string;

  @ApiPropertyOptional({
    description:
      'CODVEND, para vincular a conta ao vendedor. Sem isso o painel não ' +
      'consegue ligar a pessoa aos check-ins dela.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'CODVEND inválido' })
  @Min(1, { message: 'CODVEND inválido' })
  seller_code?: number;

  @ApiPropertyOptional({
    description:
      'Permissões marcadas. Omitido = usa o conjunto padrão do perfil.',
    isArray: true,
    type: String,
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(TODAS_PERMISSOES, {
    each: true,
    message: 'Há permissão desconhecida na lista',
  })
  permissoes?: string[];
}

export class UpdateAdminUserDto {
  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @Transform(aparar)
  @IsString()
  @IsNotEmpty({ message: 'Informe o nome' })
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(aparar)
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(255)
  email?: string;

  @ApiPropertyOptional({ enum: PERFIS })
  @IsOptional()
  @Transform(aparar)
  @IsIn(PERFIS, { message: 'Perfil inválido' })
  role?: string;

  @ApiPropertyOptional({ description: 'false bloqueia o acesso na hora.' })
  @IsOptional()
  @IsBoolean()
  released?: boolean;

  @ApiPropertyOptional({ minLength: 8 })
  @IsOptional()
  @IsString()
  @MinLength(8, { message: 'A senha precisa de ao menos 8 caracteres' })
  password?: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'CODVEND da conta; null tira o vínculo. A pessoa precisa entrar de novo.',
  })
  @IsOptional()
  @IsInt({ message: 'CODVEND inválido' })
  @Min(1, { message: 'CODVEND inválido' })
  seller_code?: number | null;
}

export class SetPermissionsDto {
  @ApiProperty({
    description: 'A lista completa do que a conta pode. O que não vier, sai.',
    isArray: true,
    type: String,
  })
  @IsArray()
  @ArrayUnique()
  @IsIn(TODAS_PERMISSOES, {
    each: true,
    message: 'Há permissão desconhecida na lista',
  })
  permissoes!: string[];
}

export class ListAdminUsersDto {
  @ApiPropertyOptional({ enum: PERFIS })
  @IsOptional()
  @Transform(aparar)
  @IsIn(PERFIS, { message: 'Perfil inválido' })
  role?: string;

  @ApiPropertyOptional({ description: 'Trecho do nome ou do e-mail.' })
  @IsOptional()
  @Transform(aparar)
  @IsString()
  @MaxLength(120)
  busca?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

class FiltroPeriodoDto {
  // A data vai crua para um to_date do Oracle; o formato é conferido aqui para
  // o erro sair como 412 de campo, e não como erro do banco.
  @ApiPropertyOptional({ description: 'AAAA-MM-DD, inclusive.' })
  @IsOptional()
  @Transform(aparar)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Data inicial deve ser AAAA-MM-DD' })
  de?: string;

  @ApiPropertyOptional({ description: 'AAAA-MM-DD, inclusive.' })
  @IsOptional()
  @Transform(aparar)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Data final deve ser AAAA-MM-DD' })
  ate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number;
}

export class ListAdminCheckinsDto extends FiltroPeriodoDto {
  @ApiPropertyOptional({ description: 'CODVEND. Vazio = todos.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'CODVEND inválido' })
  @Min(1, { message: 'CODVEND inválido' })
  codvend?: number;

  @ApiPropertyOptional({ description: 'Busca por nome, razão social, CNPJ ou código do cliente.' })
  @IsOptional()
  @Transform(aparar)
  @IsString()
  @MaxLength(120)
  cliente?: string;

  @ApiPropertyOptional({ description: 'Busca por nome/apelido ou código do vendedor.' })
  @IsOptional()
  @Transform(aparar)
  @IsString()
  @MaxLength(120)
  vendedor?: string;

  @ApiPropertyOptional({ description: 'Página (começa em 1).' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}

export class ListAdminFichasDto extends FiltroPeriodoDto {
  @ApiPropertyOptional({ description: 'CODVEND. Vazio = todos.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'CODVEND inválido' })
  @Min(1, { message: 'CODVEND inválido' })
  seller_code?: number;

  @ApiPropertyOptional({ description: 'CNPJ com ou sem máscara.' })
  @IsOptional()
  @Transform(aparar)
  @IsString()
  @MaxLength(20)
  cnpj?: string;
}
