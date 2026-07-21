import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches, MinLength } from 'class-validator';

export class RegisterUserDto {
  @ApiProperty({ description: 'CNPJ da empresa (com ou sem máscara).' })
  @IsString()
  @IsNotEmpty({ message: 'O CNPJ é obrigatório' })
  cgc_cpf!: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8, { message: 'A senha deve ter no mínimo 8 caracteres' })
  password!: string;
}

export class VerifyCodeDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'O CNPJ é obrigatório' })
  cgc_cpf!: string;

  /**
   * String, nunca número: a API antiga validava `integer`, o que rejeitava
   * silenciosamente os ~1% de códigos com zero à esquerda que ela mesma gerava.
   */
  @ApiProperty({ example: '048213' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'O código deve ter 6 dígitos' })
  code!: string;
}

export class ChangePasswordDto {
  @ApiProperty({ example: '048213' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'O código deve ter 6 dígitos' })
  code!: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8, { message: 'A senha deve ter no mínimo 8 caracteres' })
  password!: string;
}
