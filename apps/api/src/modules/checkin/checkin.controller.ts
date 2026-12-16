import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { CheckinService } from './checkin.service';
import { CheckinFotoService } from './checkin-foto.service';
import { CreateCheckinDto } from './dto/checkin.dto';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { AcessoService } from '../../common/auth/acesso.service';

class ListCheckinsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number;
}

/**
 * Check-in de visita: o vendedor chega no cliente e registra com o GPS.
 *
 * Grava na tabela `checkins` do B2B — o histórico fica no servidor e
 * sobrevive a desinstalar o app.
 */
@ApiTags('checkins')
@Controller('checkins')
export class CheckinController {
  constructor(
    private readonly checkinService: CheckinService,
    private readonly fotoService: CheckinFotoService,
    private readonly acesso: AcessoService,
  ) {}

  @Post()
  @RequirePermission(PERMISSOES.CHECKIN_REGISTRAR)
  // 200 e não o 201 padrão do Nest: o RestClient do app trata qualquer outro
  // código como erro, e o check-in gravava mas aparecia como falha na tela.
  @HttpCode(HttpStatus.OK)
  // multipart porque a foto da fachada vem junto: sem ela não há visita, e
  // separar em duas chamadas abriria a janela de check-in sem prova.
  @UseInterceptors(FileInterceptor('foto'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Registra a visita com a foto da fachada. Recusa fora de 200 m sem ' +
      'justificativa, e recusa sem foto.',
  })
  async registrar(
    @Body() body: CreateCheckinDto,
    @UploadedFile() foto: Express.Multer.File,
    @UsuarioLogado() usuario: Sessao,
  ) {
    // Check-in é de quem está logado, num cliente da carteira dele.
    body.codvend = this.acesso.vendedor(usuario, body.codvend);
    const parceiro = await this.acesso.exigirClienteComEndereco(
      usuario,
      body.codparc,
    );
    return this.checkinService.registrar(body, foto, parceiro);
  }

  @Get('seller/:codvend/fotos')
  @RequirePermission(PERMISSOES.CHECKIN_VER)
  @ApiOperation({
    summary: 'Fotos de fachada do vendedor, com link e metadados.',
  })
  async fotos(
    @Param('codvend', ParseIntPipe) codvend: number,
    @Query() query: ListCheckinsDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.fotoService.doVendedor(this.acesso.vendedor(usuario, codvend), query.limit);
  }

  @Get('seller/:codvend')
  @RequirePermission(PERMISSOES.CHECKIN_VER)
  @ApiOperation({ summary: 'Histórico de check-ins do vendedor.' })
  async doVendedor(
    @Param('codvend', ParseIntPipe) codvend: number,
    @Query() query: ListCheckinsDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.checkinService.doVendedor(this.acesso.vendedor(usuario, codvend), query.limit);
  }

  @Get('seller/:codvend/ultimos')
  @RequirePermission(PERMISSOES.CHECKIN_VER)
  @ApiOperation({
    summary: 'Último check-in de cada cliente da carteira, para a lista.',
  })
  async ultimos(
    @Param('codvend', ParseIntPipe) codvend: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.checkinService.ultimoPorCliente(this.acesso.vendedor(usuario, codvend));
  }
}
