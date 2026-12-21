import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Body,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
  Optional,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SettingsService } from './settings.service';
import { ArmazenamentoPainelService } from '../armazenamento/armazenamento-painel.service';
import { ErpPainelService } from '../erp/erp-painel.service';
import { GatewayPainelService } from '../erp-gateway/gateway-painel.service';
import { chaveDoSlug, SLUGS } from './settings.catalog';
import {
  SalvarAgenteDto,
  SalvarArmazenamentoDto,
  SalvarErpDto,
  SalvarGatewayDto,
  SalvarAppVersaoDto,
  SalvarMercadoPagoDto,
  SalvarSmtpDto,
  SalvarOrdemSmtpDto,
  SalvarBloqueioEmailDto,
  SalvarGoogleGeocodingDto,
  SalvarTextosDto,
  VerificarAppVersaoDto,
} from './settings.dto';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { LicencaService } from '../../common/licenca/licenca.service';
import { RECURSOS } from '../../common/licenca/recursos.catalog';
import { ExigeRecurso } from '../../common/licenca/recurso.decorator';

/**
 * Configurações da vitrine.
 *
 * As rotas de leitura da marca são **públicas** — o front lê antes de qualquer
 * login, como `/banners` e `/brands`. Gravar e ler textos editáveis exige
 * `admin.config.gerenciar`.
 *
 * O arquivo é endereçado por slug (`logo`, `logo-rodape`) em vez de uma rota
 * por peça: a lista vive em `settings.catalog.ts`, e o próximo arquivo
 * configurável entra lá sem controller novo.
 */
@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly armazenamento: ArmazenamentoPainelService,
    private readonly erp: ErpPainelService,
    private readonly gateway: GatewayPainelService,
    @Optional() private readonly licenca?: LicencaService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Configurações que a vitrine usa.' })
  async publicas() {
    return this.settingsService.publicas();
  }

  @Get('textos')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Os textos editáveis, com os valores atuais.' })
  async textos() {
    return this.settingsService.textos();
  }

  @Patch()
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Grava contato e redes sociais de uma vez.' })
  async salvarTextos(@Body() body: SalvarTextosDto) {
    // Sem personalização, os campos de marca do formulário são ignorados; o
    // resto (contato, redes) continua salvando.
    const valores = (!this.licenca || (await this.licenca.ligado(RECURSOS.PERSONALIZACAO)))
      ? body.valores
      : Object.fromEntries(
          Object.entries(body.valores).filter(([chave]) => !chave.startsWith('marca_')),
        );
    return this.settingsService.salvarTextos(valores);
  }

  // Antes de `:slug`, senão `agente` cai na rota de arquivo.
  @Get('agente')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Modelo do agente e se a chave está configurada.' })
  async agente() {
    return this.settingsService.agente();
  }

  @Patch('agente')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Grava a chave do OpenRouter e o modelo do agente.' })
  async salvarAgente(@Body() body: SalvarAgenteDto) {
    return this.settingsService.salvarAgente(body);
  }

  @Get('google-geocoding')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Chave do Google Geocoding (só o final dela).' })
  async googleGeocoding() {
    return this.settingsService.googleGeocoding();
  }

  @Patch('google-geocoding')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Valida no Google e grava a chave do Geocoding.' })
  async salvarGoogleGeocoding(@Body() body: SalvarGoogleGeocodingDto) {
    return this.settingsService.salvarGoogleGeocoding(body.chave);
  }

  @Get('erp')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Empresa padrão do ERP gravada no painel (null: vale o .env ou 1).' })
  async erpConfig() {
    return this.erp.ver();
  }

  @Patch('erp')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Grava a empresa padrão do ERP, conferida pela API Gateway.' })
  async salvarErp(@Body() body: SalvarErpDto) {
    return this.erp.salvar(body);
  }

  @Get('erp/gateway')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Credenciais da API Gateway do Sankhya (sem os segredos) e nota modelo.' })
  async gatewayConfig() {
    return this.gateway.ver();
  }

  @Patch('erp/gateway')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Testa um login e grava as credenciais da API Gateway e a nota modelo.' })
  async salvarGateway(@Body() body: SalvarGatewayDto) {
    return this.gateway.salvar(body);
  }

  @Post('erp/gateway/teste')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Login na API Gateway e consulta da empresa padrão.' })
  async testarGateway() {
    return this.gateway.testar();
  }

  @Get('armazenamento')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Integração de armazenamento S3 (sem a chave secreta).' })
  async armazenamentoConfig() {
    return this.armazenamento.ver();
  }

  @Patch('armazenamento')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Grava a integração de armazenamento S3.' })
  async salvarArmazenamento(@Body() body: SalvarArmazenamentoDto) {
    return this.armazenamento.salvar(body);
  }

  @Post('armazenamento/teste')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({
    summary: 'Envia uma foto de teste, abre o link público e apaga a foto.',
  })
  async testarArmazenamento() {
    return this.armazenamento.testar();
  }

  @Get('smtp')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Servidor de e-mail (sem a senha).' })
  async smtp() {
    return this.settingsService.smtp();
  }

  @Patch('smtp')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Grava o servidor de e-mail.' })
  async salvarSmtp(@Body() body: SalvarSmtpDto) {
    return this.settingsService.salvarSmtp(body);
  }

  @Get('smtp-ordem')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Qual servidor de e-mail envia primeiro.' })
  async ordemSmtp() {
    return this.settingsService.ordemSmtp();
  }

  @Patch('smtp-ordem')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Define qual servidor de e-mail envia primeiro.' })
  async salvarOrdemSmtp(@Body() body: SalvarOrdemSmtpDto) {
    return this.settingsService.salvarOrdemSmtp(body.primeiro);
  }

  @Get('email-bloqueio')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Bloqueio de códigos seguidos para o mesmo e-mail.' })
  async bloqueioEmail() {
    return this.settingsService.bloqueioEmail();
  }

  @Patch('email-bloqueio')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Liga/desliga o bloqueio e define o intervalo.' })
  async salvarBloqueioEmail(@Body() body: SalvarBloqueioEmailDto) {
    return this.settingsService.salvarBloqueioEmail(body);
  }

  @Get('smtp-reserva')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Servidor de e-mail de reserva (sem a senha).' })
  async smtpReserva() {
    return this.settingsService.smtp('reserva');
  }

  @Patch('smtp-reserva')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Grava o servidor de e-mail de reserva (SendPulse).' })
  async salvarSmtpReserva(@Body() body: SalvarSmtpDto) {
    return this.settingsService.salvarSmtp(body, 'reserva');
  }

  /**
   * O app pergunta ao abrir e ao voltar do segundo plano. Sem sessão (vale
   * antes do login), mas com a X-API-KEY do build, como o resto.
   */
  @Get('app-versao/verificar')
  @ApiOperation({ summary: 'Se a versão instalada do app precisa atualizar.' })
  async verificarAppVersao(@Query() q: VerificarAppVersaoDto) {
    return this.settingsService.verificarAppVersao(q.versao ?? '');
  }

  @Get('app-versao')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Regra de atualização obrigatória do app.' })
  async appVersao() {
    return this.settingsService.appVersao();
  }

  @Patch('app-versao')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Grava a regra de atualização do app.' })
  async salvarAppVersao(@Body() body: SalvarAppVersaoDto) {
    return this.settingsService.salvarAppVersao(body);
  }

  @Get('mercadopago')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({
    summary: 'Configuração do Mercado Pago no painel (sem segredos em claro).',
  })
  async mercadoPago() {
    return this.settingsService.mercadoPago();
  }

  @Patch('mercadopago')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({
    summary: 'Grava credenciais e CODTIPVENDA do Mercado Pago (validados no ERP).',
  })
  async salvarMercadoPago(@Body() body: SalvarMercadoPagoDto) {
    return this.settingsService.salvarMercadoPago(body);
  }

  @Get('arquivos')
  @ApiOperation({ summary: 'Quais arquivos o painel pode configurar.' })
  arquivos() {
    return this.settingsService.arquivos();
  }

  /**
   * Entrega o próprio arquivo, lido do MinIO pela rede interna.
   *
   * Assim o `<img src>` aponta para um endereço estável na API. Antes era um
   * redirect para o bucket, e o link dependia do endereço público do MinIO
   * (`MINIO_PUBLIC_URL`): sem DNS para ele, a imagem não abria no painel nem
   * entrava no Excel do orçamento. Cache curto: o painel muda o `?v=` a cada
   * troca, e o resto pega a nova em minutos.
   */
  // @Public() dispensa a X-API-KEY: quem carrega isto é uma tag <img>, que não
  // manda cabeçalho nenhum. É logo de site público — não há o que proteger.
  @Public()
  @Get(':slug')
  @ApiOperation({ summary: 'O arquivo configurado.' })
  async arquivo(@Param('slug') slug: string, @Res() res: Response) {
    const { conteudo, mime } = await this.settingsService.lerArquivo(
      this.exigirChave(slug),
    );
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=300');
    conteudo.pipe(res);
  }

  @Put(':slug')
  @ExigeRecurso(RECURSOS.PERSONALIZACAO)
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @UseInterceptors(FileInterceptor('arquivo'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Troca um arquivo da vitrine.' })
  async salvar(
    @Param('slug') slug: string,
    @UploadedFile() arquivo: Express.Multer.File,
  ) {
    return this.settingsService.salvarArquivo(this.exigirChave(slug), arquivo);
  }

  @Delete(':slug')
  @ExigeRecurso(RECURSOS.PERSONALIZACAO)
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Remove o arquivo e volta ao padrão.' })
  async remover(@Param('slug') slug: string) {
    return this.settingsService.removerArquivo(this.exigirChave(slug));
  }

  private exigirChave(slug: string) {
    const chave = chaveDoSlug(slug);
    if (!chave) {
      throw new BadRequestException(
        `Configuração desconhecida. Use: ${SLUGS.join(', ')}.`,
      );
    }
    return chave;
  }
}
