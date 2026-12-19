import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
  NotEquals,
} from 'class-validator';

/** UUID RFC 4122 (versões 1 a 5, variante 8/9/a/b). */
export const ORDER_UUID_RFC4122_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Formato legado gerado pelo app Flutter publicado (`draft_local_datasource.dart`).
 * Mantido até a migração do app para UUID v4 (RFC 4122).
 */
export const ORDER_UUID_FLUTTER_LEGACY_REGEX =
  /^[0-9a-f]{10,20}-[0-9a-f]{16}$/i;

/** Aceita UUID RFC 4122 ou o formato legado do app Flutter. */
export const ORDER_UUID_REGEX = new RegExp(
  `^(?:${ORDER_UUID_RFC4122_REGEX.source.slice(1, -1)}|${ORDER_UUID_FLUTTER_LEGACY_REGEX.source.slice(1, -1)})$`,
  'i',
);

export class CreateOrderItemDto {
  @Type(() => Number)
  @IsInt({ message: 'Produto inválido' })
  @Min(1, { message: 'Produto inválido' })
  codprod!: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'Quantidade inválida' })
  @Min(0.01, { message: 'Quantidade deve ser maior que zero' })
  quantidade!: number;

  /**
   * Ignorado na gravação: quem define o preço é a tabela vigente do cliente no
   * ERP (INFORMARPRECO 'False' — veja OrderService.create). Continua aceito no
   * corpo para não quebrar o app, que manda o preço de referência da vitrine.
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Valor unitário inválido' })
  @Min(0, { message: 'Valor unitário inválido' })
  valor_unitario?: number;

  /**
   * Local de estoque de origem. Opcional: o app não tem como saber esse código
   * (cada produto fica num local diferente), então quando vem vazio o servidor
   * escolhe o local com mais saldo.
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Local de estoque inválido' })
  @Min(0, { message: 'Local de estoque inválido' })
  codlocal?: number;

  /**
   * Unidade em que `quantidade` está (CX, PT...). Vazia = unidade padrão do
   * produto. Só vale a padrão ou uma alternativa ativa da TGFVOA; o ERP
   * converte e grava na padrão.
   */
  @IsOptional()
  @IsString({ message: 'Unidade inválida' })
  @MaxLength(6, { message: 'Unidade inválida' })
  codvol?: string;

  /**
   * Preço unitário combinado pelo vendedor, na unidade do item. Vazio = o
   * preço do ERP. Acima do preço do ERP vira excedente (comissão); abaixo,
   * desconto no item — passando do limite da negociação, o ERP pede
   * liberação. Produto em promoção não aceita.
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'Preço inválido' })
  @Min(0.01, { message: 'Preço inválido' })
  preco_ajustado?: number;
}

export class CreateOrderDto {
  /**
   * Identificador do rascunho, gerado no cliente quando o pedido nasce.
   *
   * É a trava obrigatória contra pedido duplicado (reenvio de rede, timeout ou
   * duplo clique). Aceita UUID RFC 4122 ou o formato legado do app Flutter
   * publicado (`/^[0-9a-f]{10,20}-[0-9a-f]{16}$/i`).
   */
  @IsNotEmpty({ message: 'uuid é obrigatório' })
  @IsString({ message: 'uuid inválido' })
  @MaxLength(64, { message: 'uuid inválido' })
  @Matches(ORDER_UUID_REGEX, {
    message: 'uuid deve ser um UUID válido (RFC 4122) ou formato legado do app',
  })
  uuid!: string;

  /**
   * Versão do rascunho, incrementada pelo app a cada edição.
   *
   * É o que separa reenvio de rede (mesma revisão → devolve o pedido que já
   * existe) de edição offline (revisão maior → refaz o pedido no ERP, que é a
   * única via em que o ERP precifica).
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Revisão inválida' })
  @Min(0, { message: 'Revisão inválida' })
  revisao?: number;

  /**
   * Quem montou o pedido. Vira `AD_ORIGEM` na TGFCAB:
   * `'vendedor'` -> '1' (Ativa), `'empresa'` -> '2' (Passiva).
   *
   * Padrão 'vendedor' porque é o que os 799.700 pedidos da TOP 1000 usam — o
   * B2B com a empresa comprando sozinha é que é o caso novo.
   */
  @IsOptional()
  @IsIn(['vendedor', 'empresa'], { message: 'Origem inválida' })
  origem?: 'vendedor' | 'empresa';

  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc!: number;

  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  codvend!: number;

  @Type(() => Number)
  @IsInt({ message: 'Empresa inválida' })
  @Min(1, { message: 'Empresa inválida' })
  codemp!: number;

  /**
   * Tipo de negociação (prazo/forma de pagamento).
   * Obrigatório quando `pagamento_online` não é enviado; quando `pagamento_online`
   * é informado, este campo é ignorado e o servidor usa o CODTIPVENDA das settings.
   */
  @ValidateIf((o: CreateOrderDto) => !o.pagamento_online)
  @Type(() => Number)
  @IsInt({ message: 'Negociação inválida' })
  @Min(1, { message: 'Negociação inválida' })
  codtipvenda?: number;

  /**
   * Pagamento online via Mercado Pago (somente empresa logada com CNPJ).
   * Quando informado, resolve o CODTIPVENDA das settings e impede confirmação manual.
   */
  @IsOptional()
  @IsIn(['cartao', 'pix', 'boleto'], {
    message: 'Meio de pagamento online inválido',
  })
  pagamento_online?: 'cartao' | 'pix' | 'boleto';

  /**
   * Tipo de frete. 'S' (por conta do emitente) em 801.328 dos pedidos reais
   * contra 3 em 'N', então é o padrão.
   *
   */
  @IsOptional()
  @IsIn(['S', 'N'], { message: 'Tipo de frete inválido' })
  tipfrete?: string;

  /**
   * Frete estimado na tela. O que vale é o que o ERP calcula pela
   * transportadora e cidade (OrderService.gravarFrete); este só entra se o
   * cálculo do ERP não responder.
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Valor do frete inválido' })
  @Min(0, { message: 'Valor do frete inválido' })
  vlrfrete?: number;

  /**
   * Transportadora escolhida pelo cliente (CODPARC com TRANSPORTADORA = 'S').
   * Sem ela vale a que o ERP tira do cadastro do cliente. As opções sem
   * transportadora de `/carriers/opcoes` vêm com código negativo: -1 retirar
   * no local, -2 frete a combinar (CODPARC_RETIRADA/CODPARC_A_COMBINAR).
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Transportadora inválida' })
  @Min(-2, { message: 'Transportadora inválida' })
  @NotEquals(0, { message: 'Transportadora inválida' })
  codparctransp?: number;

  /**
   * Endereço de entrega salvo do cliente (contato da TGFCTT). Sem ele, a
   * entrega é no endereço do cadastro. A cidade sai do endereço — não do app.
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Endereço de entrega inválido' })
  @Min(1, { message: 'Endereço de entrega inválido' })
  codcontato_entrega?: number;

  /**
   * Pedido principal: preenchido, este pedido vira complemento dele (TOP 1008,
   * mesmo cliente, mesma entrega, mesma forma de pagamento).
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Pedido principal inválido' })
  @Min(1, { message: 'Pedido principal inválido' })
  nunota_principal?: number;

  /**
   * Observação do pedido (TGFCAB.AD_OBSPED, 4000 posições; o ERP ainda põe
   * "** Aguardar Complemento **" na frente quando é o caso).
   */
  @IsOptional()
  @IsString({ message: 'Observação inválida' })
  @MaxLength(3900, { message: 'Observação com até 3900 caracteres' })
  observacao?: string;

  /** Marca no pedido (AD_AGUARDCOMPL) que ainda vem complemento. */
  @IsOptional()
  @IsBoolean({ message: 'Aguarda complemento inválido' })
  aguarda_complemento?: boolean;

  @IsArray()
  @ArrayNotEmpty({ message: 'Informe ao menos um item' })
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  itens!: CreateOrderItemDto[];
}
