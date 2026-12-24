import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { BannerService } from './banner.service';
import { BannerSlot, IDS_DE_SLOT, ROTACAO } from './banner.slots';
import { LINK_PERMITIDO, MENSAGEM_LINK } from './banner.link';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { Public } from '../../common/decorators/public.decorator';

const MENSAGEM_ROTACAO = `O tempo vai de ${ROTACAO.minimo} a ${ROTACAO.maximo} segundos`;

/**
 * Data da agenda. Vazio (ou nulo) limpa aquele lado: "sem data para sair".
 * Chega como string ISO com fuso — no multipart e no JSON.
 */
const DataDaAgenda = () =>
  Transform(({ value }: { value: unknown }) =>
    value === '' || value === null || value === 'null'
      ? null
      : value === undefined
        ? undefined
        : new Date(String(value)),
  );

class ListarBannersDto {
  @IsOptional()
  @IsIn(IDS_DE_SLOT, { message: 'Espaço inválido' })
  slot?: BannerSlot;
}

class CriarBannerDto {
  @IsIn(IDS_DE_SLOT, { message: 'Escolha onde o banner aparece' })
  slot!: BannerSlot;

  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Título deve ter no máximo 120 caracteres' })
  titulo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Link deve ter no máximo 500 caracteres' })
  @Matches(LINK_PERMITIDO, { message: MENSAGEM_LINK })
  link?: string;

  @IsOptional()
  @DataDaAgenda()
  @IsDate({ message: 'Data de entrada inválida' })
  inicia_em?: Date | null;

  @IsOptional()
  @DataDaAgenda()
  @IsDate({ message: 'Data de saída inválida' })
  termina_em?: Date | null;
}

class AtualizarBannerDto {
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Título deve ter no máximo 120 caracteres' })
  titulo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Link deve ter no máximo 500 caracteres' })
  @Matches(LINK_PERMITIDO, { message: MENSAGEM_LINK })
  link?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Ordem inválida' })
  @Min(0, { message: 'Ordem inválida' })
  @Max(999, { message: 'Ordem inválida' })
  ordem?: number;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === 'true')
  @IsBoolean({ message: 'Ativo inválido' })
  ativo?: boolean;

  @IsOptional()
  @DataDaAgenda()
  @IsDate({ message: 'Data de entrada inválida' })
  inicia_em?: Date | null;

  @IsOptional()
  @DataDaAgenda()
  @IsDate({ message: 'Data de saída inválida' })
  termina_em?: Date | null;
}

class ReordenarDto {
  @IsIn(IDS_DE_SLOT, { message: 'Espaço inválido' })
  slot!: BannerSlot;

  /** A nova sequência inteira do slot, do primeiro ao último. */
  @IsArray({ message: 'Informe a nova ordem' })
  @Type(() => Number)
  @IsInt({ each: true, message: 'Ordem inválida' })
  ids!: number[];
}

class RotacaoDto {
  @IsInt({ message: MENSAGEM_ROTACAO })
  @Min(ROTACAO.minimo, { message: MENSAGEM_ROTACAO })
  @Max(ROTACAO.maximo, { message: MENSAGEM_ROTACAO })
  segundos!: number;
}

/**
 * Cadastro dos banners da vitrine.
 *
 * `GET /api/banners/slots` e `GET /api/banners` são **públicos** (só API key) —
 * é o que a home consome antes de qualquer login, como `/companies` e
 * `/product-groups`. `GET /api/banners`, com ou sem `slot`, devolve só peça
 * ligada e dentro da agenda. O resto exige `admin.banners.gerenciar`.
 */
@ApiTags('banners')
@Controller('banners')
export class BannerController {
  constructor(private readonly bannerService: BannerService) {}

  @Get('slots')
  @ApiOperation({ summary: 'Espaços onde um banner pode aparecer.' })
  async slots() {
    return this.bannerService.slots();
  }

  @Get()
  @ApiOperation({ summary: 'Banners ativos de um espaço, na ordem da rotação.' })
  async publicos(@Query() query: ListarBannersDto) {
    if (!query.slot) return this.bannerService.vitrine();
    return this.bannerService.publicos(query.slot);
  }

  /**
   * A arte, lida do MinIO pela rede interna — mesmo esquema do logo em
   * `/settings/:slug`. O endereço público do MinIO não tem DNS, então o link
   * direto para o bucket não abria nem na loja nem no app.
   */
  // @Public(): quem carrega é <img>/Image.network, que não manda X-API-KEY.
  @Public()
  @Get(':id/imagem')
  @ApiOperation({ summary: 'A imagem do banner.' })
  async imagem(
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
    @Query('versao') versao?: string,
  ) {
    const { conteudo, mime } = await this.bannerService.lerImagem(
      BigInt(id),
      versao === 'celular',
    );
    res.setHeader('Content-Type', mime);
    // A arte de um id nunca muda: trocar a imagem é cadastrar outro banner.
    res.setHeader('Cache-Control', 'public, max-age=86400');
    conteudo.pipe(res);
  }

  @Get('admin')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_BANNERS_GERENCIAR)
  @ApiOperation({ summary: 'Todos os banners, inclusive os desligados.' })
  async listar(@Query() query: ListarBannersDto) {
    return this.bannerService.listar(query.slot);
  }

  @Post()
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_BANNERS_GERENCIAR)
  // 200 e não 201: o cliente trata qualquer outro código como erro.
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'imagem', maxCount: 1 },
      { name: 'imagem_celular', maxCount: 1 },
    ]),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Cadastra um banner num espaço.' })
  async criar(
    @Body() body: CriarBannerDto,
    @UploadedFiles()
    arquivos: Record<'imagem' | 'imagem_celular', Express.Multer.File[] | undefined>,
  ) {
    return this.bannerService.criar({
      ...body,
      arquivo: arquivos?.imagem?.[0],
      arquivoCelular: arquivos?.imagem_celular?.[0],
    });
  }

  @Put('rotacao')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_BANNERS_GERENCIAR)
  @ApiOperation({ summary: 'Tempo de cada arte na vitrine rotativa.' })
  async rotacao(@Body() body: RotacaoDto) {
    return this.bannerService.definirRotacao(body.segundos);
  }

  @Put('ordem')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_BANNERS_GERENCIAR)
  @ApiOperation({ summary: 'Reordena a rotação de um espaço inteiro.' })
  async reordenar(@Body() body: ReordenarDto) {
    return this.bannerService.reordenar(
      body.slot,
      body.ids.map((id) => BigInt(id)),
    );
  }

  @Patch(':id')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_BANNERS_GERENCIAR)
  @ApiOperation({ summary: 'Muda título, link, ordem, agenda ou liga/desliga.' })
  async atualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: AtualizarBannerDto,
  ) {
    return this.bannerService.atualizar(BigInt(id), body);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @RequirePermission(PERMISSOES.ADMIN_BANNERS_GERENCIAR)
  @ApiOperation({ summary: 'Apaga o banner e a arte no bucket.' })
  async remover(@Param('id', ParseIntPipe) id: number) {
    return this.bannerService.remover(BigInt(id));
  }
}
