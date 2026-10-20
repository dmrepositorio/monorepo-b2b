import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Body,
  Param,
  Patch,
  Put,
  Res,
  UploadedFile,
  UseInterceptors,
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
import { chaveDoSlug, SLUGS } from './settings.catalog';
import { SalvarAgenteDto, SalvarTextosDto } from './settings.dto';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

/**
 * Configurações da vitrine.
 *
 * As rotas de leitura são **públicas** — o front lê antes de qualquer login,
 * como `/companies` e `/banners`. Gravar exige `admin.config.gerenciar`.
 *
 * O arquivo é endereçado por slug (`logo`, `logo-rodape`) em vez de uma rota
 * por peça: a lista vive em `settings.catalog.ts`, e o próximo arquivo
 * configurável entra lá sem controller novo.
 */
@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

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
    return this.settingsService.salvarTextos(body.valores);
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

  @Get('arquivos')
  @ApiOperation({ summary: 'Quais arquivos o painel pode configurar.' })
  arquivos() {
    return this.settingsService.arquivos();
  }

  /**
   * Redireciona para a URL assinada do bucket em vez de devolvê-la no JSON.
   *
   * Assim o `<img src>` do front aponta para um endereço estável: a assinatura
   * do MinIO expira em uma hora, e o logo vive dentro de página renderizada no
   * servidor e cacheada.
   */
  // @Public() dispensa a X-API-KEY: quem carrega isto é uma tag <img>, que não
  // manda cabeçalho nenhum. É logo de site público — não há o que proteger.
  @Public()
  @Get(':slug')
  @ApiOperation({ summary: 'O arquivo configurado (302 para o bucket).' })
  async arquivo(@Param('slug') slug: string, @Res() res: Response) {
    const url = await this.settingsService.urlDoArquivo(this.exigirChave(slug));
    res.redirect(302, url);
  }

  @Put(':slug')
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
