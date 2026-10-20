import { IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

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
