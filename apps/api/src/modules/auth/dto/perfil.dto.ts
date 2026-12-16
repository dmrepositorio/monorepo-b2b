import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class AlterarSenhaDto {
  @ApiProperty({ description: 'Senha atual, para confirmar que é a pessoa.' })
  @IsString({ message: 'Informe a senha atual' })
  @MinLength(1, { message: 'Informe a senha atual' })
  @MaxLength(100)
  senha_atual!: string;

  @ApiProperty({ description: 'Nova senha, com no mínimo 8 caracteres.' })
  @IsString({ message: 'Informe a nova senha' })
  @MinLength(8, { message: 'A senha deve ter no mínimo 8 caracteres' })
  @MaxLength(72, { message: 'A senha deve ter no máximo 72 caracteres' })
  nova_senha!: string;
}

export class AlterarEmailDto {
  @ApiProperty()
  @IsEmail({}, { message: 'Informe um e-mail válido' })
  @MaxLength(120, { message: 'E-mail muito longo' })
  email!: string;
}
