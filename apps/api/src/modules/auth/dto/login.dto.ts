import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

/** Valores aceitos pelo app Flutter (UserType.value): 'seller' | 'b2b'. */
export enum LoginType {
  SELLER = 'seller',
  B2B = 'b2b',
}

export class LoginQueryDto {
  @ApiProperty({ enum: LoginType, description: 'seller = vendedor, b2b = empresa' })
  @IsEnum(LoginType, { message: 'type deve ser seller ou b2b' })
  type!: LoginType;
}

export class LoginBodyDto {
  @ApiPropertyOptional({ description: 'E-mail do vendedor (ou o usuário do ERP do vínculo antigo). Obrigatório quando type=seller.' })
  @IsOptional()
  @IsString()
  username?: string;

  @ApiPropertyOptional({ description: 'CNPJ da empresa. Obrigatório quando type=b2b.' })
  @IsOptional()
  @IsString()
  cgc_cpf?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'A senha é obrigatória' })
  password!: string;

  /** O app envia o token do gateway no corpo; não é usado na autenticação. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  token?: string;
}
