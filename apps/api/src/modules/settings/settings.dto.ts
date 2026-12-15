import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsUrl, Matches, IsInt, IsObject, Max, Min, ValidateIf, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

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

export class SalvarGoogleGeocodingDto {
  /** Vazio apaga a chave do painel e volta a valer o `.env`. */
  @IsOptional()
  @IsString({ message: 'Chave inválida' })
  @MaxLength(200, { message: 'Chave muito longa' })
  chave?: string;
}

export class SalvarBloqueioEmailDto {
  @IsBoolean({ message: 'Informe se o bloqueio está ligado' })
  ativo!: boolean;

  @IsInt({ message: 'Intervalo inválido' })
  @Min(1, { message: 'Intervalo mínimo de 1 minuto' })
  @Max(1440, { message: 'Intervalo máximo de 1440 minutos' })
  minutos!: number;
}

export class SalvarOrdemSmtpDto {
  /** `principal` = Resend primeiro; `reserva` = SendPulse primeiro. */
  @IsIn(['principal', 'reserva'], { message: 'Escolha o servidor' })
  primeiro!: 'principal' | 'reserva';
}

export class TestarSmtpDto {
  @IsEmail({}, { message: 'Informe um e-mail válido' })
  email!: string;

  /** Qual servidor testar. Ausente = principal. */
  @IsOptional()
  @IsIn(['principal', 'reserva'], { message: 'Servidor inválido' })
  servidor?: 'principal' | 'reserva';
}

const VERSAO = /^\d+\.\d+\.\d+$/;

export class SalvarAppVersaoDto {
  /** Vazio desliga: ninguém precisa atualizar. */
  @IsOptional()
  @ValidateIf((o) => !!o.versao_minima)
  @Matches(VERSAO, { message: 'Versão mínima no formato 1.2.3' })
  versao_minima?: string;

  @IsOptional()
  @ValidateIf((o) => !!o.versao_atual)
  @Matches(VERSAO, { message: 'Versão atual no formato 1.2.3' })
  versao_atual?: string;

  /** O app só abre link https da Google Play; outro endereço é recusado lá. */
  @IsOptional()
  @ValidateIf((o) => !!o.loja_url)
  @IsUrl({ protocols: ['https'], require_protocol: true, host_whitelist: ['play.google.com'] }, {
    message: 'Use o link https://play.google.com/… do app',
  })
  loja_url?: string;

  @IsOptional()
  @IsString({ message: 'Mensagem inválida' })
  @MaxLength(300, { message: 'Mensagem muito longa' })
  mensagem?: string;

  @IsBoolean({ message: 'Informe se a atualização é obrigatória' })
  forcar!: boolean;
}

export class VerificarAppVersaoDto {
  @IsOptional()
  @IsString()
  @MaxLength(20)
  versao?: string;
}

const transformarCodtipvenda = ({ value }: { value: unknown }) => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return Number(value);
};

export class SalvarMercadoPagoDto {
  /** Chave geral liga/desliga do Mercado Pago (padrão desligado; sem env). */
  @IsOptional()
  @IsBoolean({ message: 'Valor inválido para ativo' })
  ativo?: boolean;

  /** Modo operacional: somente 'teste' liberado nesta entrega ('producao' -> 409 no service). */
  @IsOptional()
  @IsIn(['teste', 'producao'], { message: 'Modo do Mercado Pago inválido' })
  modo?: 'teste' | 'producao';

  /** CNPJ da única empresa autorizada em modo teste (14 dígitos; null/vazio = ninguém vê). */
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString({ message: 'CNPJ de teste inválido' })
  @MaxLength(30, { message: 'CNPJ de teste inválido' })
  cnpj_teste?: string | null;

  /** Vazio ou ausente mantém o access token de teste atual no painel. */
  @IsOptional()
  @IsString({ message: 'Access token de teste inválido' })
  @MaxLength(300, { message: 'Access token de teste muito longo' })
  teste_access_token?: string;

  /** Quando true, remove o access token de teste salvo no painel. */
  @IsOptional()
  @IsBoolean({ message: 'Valor inválido para limpar_teste_access_token' })
  limpar_teste_access_token?: boolean;

  /** Public key de teste do Mercado Pago. Vazio/null remove do painel. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString({ message: 'Public key de teste inválida' })
  @MaxLength(300, { message: 'Public key de teste muito longa' })
  teste_public_key?: string | null;

  /** Vazio ou ausente mantém o segredo de webhook de teste atual no painel. */
  @IsOptional()
  @IsString({ message: 'Webhook secret de teste inválido' })
  @MaxLength(300, { message: 'Webhook secret de teste muito longo' })
  teste_webhook_secret?: string;

  /** Quando true, remove o segredo de webhook de teste salvo no painel. */
  @IsOptional()
  @IsBoolean({ message: 'Valor inválido para limpar_teste_webhook_secret' })
  limpar_teste_webhook_secret?: boolean;

  /** Vazio ou ausente mantém o access token atual no painel. */
  @IsOptional()
  @IsString({ message: 'Access token inválido' })
  @MaxLength(300, { message: 'Access token muito longo' })
  access_token?: string;

  /** Quando true, remove o access token salvo no painel (volta ao .env, se houver). */
  @IsOptional()
  @IsBoolean({ message: 'Valor inválido para limpar_access_token' })
  limpar_access_token?: boolean;

  /** Chave pública do Mercado Pago (usada no Secure Fields de cartão). Vazio/null remove do painel. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString({ message: 'Public key inválida' })
  @MaxLength(300, { message: 'Public key muito longa' })
  public_key?: string | null;

  /** Vazio ou ausente mantém o segredo de webhook atual no painel. */
  @IsOptional()
  @IsString({ message: 'Webhook secret inválido' })
  @MaxLength(300, { message: 'Webhook secret muito longo' })
  webhook_secret?: string;

  /** Quando true, remove o segredo de webhook salvo no painel (volta ao .env, se houver). */
  @IsOptional()
  @IsBoolean({ message: 'Valor inválido para limpar_webhook_secret' })
  limpar_webhook_secret?: boolean;

  /** CODTIPVENDA ativo no ERP para cartão. Null ou vazio desliga o meio. */
  @IsOptional()
  @Transform(transformarCodtipvenda)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt({ message: 'CODTIPVENDA do cartão inválido' })
  @Min(1, { message: 'CODTIPVENDA do cartão inválido' })
  codtipvenda_cartao?: number | null;

  /** CODTIPVENDA ativo no ERP para Pix (Mercado Pago). Null ou vazio desliga o meio. */
  @IsOptional()
  @Transform(transformarCodtipvenda)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt({ message: 'CODTIPVENDA do Pix inválido' })
  @Min(1, { message: 'CODTIPVENDA do Pix inválido' })
  codtipvenda_pix?: number | null;

  /** CODTIPVENDA ativo no ERP para boleto (Mercado Pago). Null ou vazio desliga o meio. */
  @IsOptional()
  @Transform(transformarCodtipvenda)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt({ message: 'CODTIPVENDA do boleto inválido' })
  @Min(1, { message: 'CODTIPVENDA do boleto inválido' })
  codtipvenda_boleto?: number | null;
}

/** Integração de armazenamento (S3). Campo vazio apaga o ajuste do painel. */
export class SalvarArmazenamentoDto {
  /** Vazio apaga a conexão do painel e volta a valer o `.env`. */
  @IsOptional()
  @IsString({ message: 'Endereço inválido' })
  @MaxLength(300, { message: 'Endereço muito longo' })
  endpoint?: string;

  @IsOptional()
  @IsString({ message: 'Região inválida' })
  @MaxLength(60, { message: 'Região muito longa' })
  regiao?: string;

  @IsOptional()
  @IsBoolean({ message: 'Path-style inválido' })
  path_style?: boolean;

  @IsOptional()
  @IsString({ message: 'Chave de acesso inválida' })
  @MaxLength(200, { message: 'Chave de acesso muito longa' })
  access_key?: string;

  /** Vazio ou ausente mantém a chave secreta gravada. */
  @IsOptional()
  @IsString({ message: 'Chave secreta inválida' })
  @MaxLength(500, { message: 'Chave secreta muito longa' })
  secret_key?: string;

  @IsOptional()
  @IsString({ message: 'Bucket inválido' })
  @MaxLength(63, { message: 'Bucket muito longo' })
  bucket_produtos?: string;

  @IsOptional()
  @IsString({ message: 'Pasta inválida' })
  @MaxLength(200, { message: 'Pasta muito longa' })
  prefixo_produtos?: string;

  @IsOptional()
  @IsString({ message: 'Link público inválido' })
  @MaxLength(500, { message: 'Link público muito longo' })
  url_publica_produtos?: string;
}

/** Integração com o ERP (Sankhya). Campo ausente não muda o que está gravado. */
/** Credenciais da API Gateway do Sankhya e nota modelo do pedido. */
export class SalvarGatewayDto {
  /** Vazio apaga as credenciais do Gateway. */
  @IsOptional()
  @IsString({ message: 'Client ID inválido' })
  @MaxLength(200, { message: 'Client ID muito longo' })
  clientId?: string;

  /** Vazio mantém o gravado (mesmo Client ID). */
  @IsOptional()
  @IsString({ message: 'Client Secret inválido' })
  @MaxLength(500, { message: 'Client Secret muito longo' })
  clientSecret?: string;

  /** Vazio mantém o gravado (mesmo Client ID). */
  @IsOptional()
  @IsString({ message: 'X-Token inválido' })
  @MaxLength(2000, { message: 'X-Token muito longo' })
  xToken?: string;

  @IsOptional()
  @IsIn(['sandbox', 'producao'], { message: 'Ambiente inválido' })
  ambiente?: 'sandbox' | 'producao';

  @IsOptional()
  @IsString()
  @MaxLength(20)
  confirmar?: string;

  /** Null apaga. */
  @IsOptional()
  @ValidateIf((o) => o.notaModelo !== null)
  @IsInt({ message: 'Número da nota modelo inválido' })
  @Min(1, { message: 'Número da nota modelo inválido' })
  notaModelo?: number | null;
}

export class SalvarErpDto {
  /** Vazio apaga a conexão do painel e volta a valer o `.env`. */
  @IsOptional()
  @IsString({ message: 'Endereço inválido' })
  @MaxLength(300, { message: 'Endereço muito longo' })
  url?: string;

  @IsOptional()
  @IsString({ message: 'Usuário inválido' })
  @MaxLength(100, { message: 'Usuário muito longo' })
  usuario?: string;

  /** Vazio mantém a senha gravada (mesmo usuário). */
  @IsOptional()
  @IsString({ message: 'Senha inválida' })
  @MaxLength(200, { message: 'Senha muito longa' })
  senha?: string;

  @IsOptional()
  @IsIn(['homologacao', 'producao'], { message: 'Ambiente inválido' })
  ambiente?: 'homologacao' | 'producao';

  @IsOptional()
  @IsString()
  @MaxLength(20)
  confirmar?: string;

  /** Null apaga a do painel e volta ao `.env`. */
  @IsOptional()
  @ValidateIf((o) => o.codemp !== null)
  @IsInt({ message: 'Código da empresa inválido' })
  @Min(1, { message: 'Código da empresa inválido' })
  @Max(99999, { message: 'Código da empresa inválido' })
  codemp?: number | null;
}
