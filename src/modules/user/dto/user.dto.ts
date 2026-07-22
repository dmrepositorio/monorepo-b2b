import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { CreateCustomerDto } from '../../customer/dto/customer.dto';

export class RegisterUserDto {
  @ApiProperty({ description: 'CNPJ da empresa (com ou sem máscara).' })
  @IsString()
  @IsNotEmpty({ message: 'O CNPJ é obrigatório' })
  cgc_cpf!: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8, { message: 'A senha deve ter no mínimo 8 caracteres' })
  password!: string;

  /**
   * Dados cadastrais, para o CNPJ que ainda não é parceiro no ERP.
   *
   * Sem isto o cadastro só serve a quem já é cliente — a resposta era
   * "Cliente não encontrado", sem saída. Com isto, o parceiro é criado antes
   * da conta, que é o autocadastro de fato.
   */
  @ApiPropertyOptional({ type: () => CreateCustomerDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateCustomerDto)
  cadastro?: CreateCustomerDto;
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
