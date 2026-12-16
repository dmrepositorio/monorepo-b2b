import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class ConviteDto {
  @ApiProperty()
  @IsEmail({}, { message: 'Informe um e-mail válido' })
  @MaxLength(120, { message: 'E-mail muito longo' })
  email!: string;
}

export class EsqueciSenhaDto extends ConviteDto {}

export class DefinirSenhaDto {
  @ApiProperty({ description: 'Mínimo de 8 caracteres.' })
  @IsString({ message: 'Informe a senha' })
  @MinLength(8, { message: 'A senha deve ter no mínimo 8 caracteres' })
  @MaxLength(72, { message: 'A senha deve ter no máximo 72 caracteres' })
  senha!: string;
}
