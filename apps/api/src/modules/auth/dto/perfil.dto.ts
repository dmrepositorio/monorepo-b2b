import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class AlterarSenhaDto {
  @ApiProperty({ description: 'Senha atual do ERP, para confirmar que é a pessoa.' })
  @IsString({ message: 'Informe a senha atual' })
  @MinLength(1, { message: 'Informe a senha atual' })
  @MaxLength(100)
  senha_atual!: string;

  /** As demais regras (números, sequência, repetição) são do Sankhya. */
  @ApiProperty({ description: 'Nova senha. O Sankhya aplica a política de senha dele.' })
  @IsString({ message: 'Informe a nova senha' })
  @MinLength(6, { message: 'A senha deve ter no mínimo 6 caracteres' })
  @MaxLength(100)
  nova_senha!: string;
}

export class AlterarEmailDto {
  @ApiProperty()
  @IsEmail({}, { message: 'Informe um e-mail válido' })
  @MaxLength(120, { message: 'E-mail muito longo' })
  email!: string;
}
