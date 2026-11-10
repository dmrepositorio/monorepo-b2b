import { IsEmail, IsInt, IsObject, Max, Min, ValidateIf, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class SalvarTextosDto {
  /**
   * Mapa `chave -> valor` com o formulário inteiro.
   *
   * Chave desconhecida é ignorada no service (não derruba a request): o painel
   * manda o formulário todo, e uma chave a mais por versão desencontrada não
   * pode impedir de salvar o resto. Valor vazio apaga o ajuste.
   */
  @IsObject({ message: 'Envie os valores a salvar' })
  valores!: Record<string, string>;
}

export class SalvarAgenteDto {
  /** Vazio ou ausente mantém a chave atual: o painel nunca a recebe de volta. */
  @IsOptional()
  @IsString({ message: 'Chave inválida' })
  @MaxLength(200, { message: 'Chave muito longa' })
  chave?: string;

  /** Id do modelo no OpenRouter, ex.: `anthropic/claude-haiku-5.5`. */
  @IsString({ message: 'Escolha o modelo' })
  @MinLength(3, { message: 'Escolha o modelo' })
  @MaxLength(120, { message: 'Modelo inválido' })
  modelo!: string;
}

export class SalvarSmtpDto {
  /** Vazio desliga o SMTP do painel e volta ao `.env`. */
  @IsOptional()
  @IsString({ message: 'Servidor inválido' })
  @MaxLength(200, { message: 'Servidor muito longo' })
  host?: string;

  @IsOptional()
  @IsInt({ message: 'Porta inválida' })
  @Min(1, { message: 'Porta inválida' })
  @Max(65535, { message: 'Porta inválida' })
  porta?: number;

  @IsOptional()
  @IsString({ message: 'Usuário inválido' })
  @MaxLength(200, { message: 'Usuário muito longo' })
  usuario?: string;

  /** Vazio ou ausente mantém a senha atual. */
  @IsOptional()
  @IsString({ message: 'Senha inválida' })
  @MaxLength(500, { message: 'Senha muito longa' })
  senha?: string;

  @IsOptional()
  @ValidateIf((o) => !!o.remetente_email)
  @IsEmail({}, { message: 'E-mail do remetente inválido' })
  remetente_email?: string;

  @IsOptional()
  @IsString({ message: 'Nome do remetente inválido' })
  @MaxLength(120, { message: 'Nome do remetente muito longo' })
  remetente_nome?: string;
}

export class TestarSmtpDto {
  @IsEmail({}, { message: 'Informe um e-mail válido' })
  email!: string;
}
