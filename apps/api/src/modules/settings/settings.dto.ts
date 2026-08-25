import { IsObject } from 'class-validator';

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
