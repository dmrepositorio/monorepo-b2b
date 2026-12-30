import {
  Body,
  Controller,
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
  ForbiddenException,
} from '@nestjs/common';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminUserService } from './admin-user.service';
import { AdminPanelService } from './admin-panel.service';
import { AdminFichasService } from './admin-fichas.service';
import {
  Autenticado,
  IgnoraSessao,
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { CATALOGO_PERMISSOES, PERMISSOES, PERMISSOES_DO_PERFIL } from './permissions.catalog';
import {
  AdminLoginDto,
  CreateAdminUserDto,
  ListAdminCheckinsDto,
  ListAdminFichasDto,
  ListAdminUsersDto,
  SetPermissionsDto,
  UpdateAdminUserDto,
} from './dto/admin.dto';

/**
 * Login do painel de admin.
 *
 * Separado do `/gateway/login` do app porque a regra é outra: aqui só entra
 * quem tem senha local, e o vendedor comum autentica no Sankhya.
 */
@ApiTags('admin')
@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly usuarios: AdminUserService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @IgnoraSessao()
  // O painel manda em permissão de todo mundo: força bruta aqui vale mais a
  // pena para o atacante do que em qualquer outra rota.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Entra no painel e devolve o token da sessão.' })
  async login(@Body() dto: AdminLoginDto) {
    return this.usuarios.login(dto.email.toLowerCase(), dto.password);
  }

  @Get('me')
  @Autenticado()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Quem está logado e o que pode.' })
  me(@UsuarioLogado() usuario: Sessao) {
    return usuario;
  }
}

/** Cadastro de usuários e do que cada um vê no app. */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin/users')
export class AdminUserController {
  constructor(private readonly usuarios: AdminUserService) {}

  @Get()
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_VER)
  @ApiOperation({ summary: 'Lista as contas, com perfil e permissões.' })
  async listar(@Query() query: ListAdminUsersDto) {
    return this.usuarios.listar(query);
  }

  @Get(':id')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_VER)
  @ApiOperation({ summary: 'Uma conta.' })
  async porId(@Param('id', ParseIntPipe) id: number) {
    return this.usuarios.porId(id);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_GERENCIAR)
  @ApiOperation({
    summary: 'Cria conta com perfil, senha e permissões (ou as do perfil).',
  })
  async criar(@Body() dto: CreateAdminUserDto, @UsuarioLogado() ator: Sessao) {
    if (dto.role === 'admin') exigirAdmin(ator);
    return this.usuarios.criar(dto);
  }

  @Patch(':id')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_GERENCIAR)
  @ApiOperation({ summary: 'Altera nome, e-mail, perfil, senha, bloqueio ou CODVEND.' })
  async atualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateAdminUserDto,
    @UsuarioLogado() ator: Sessao,
  ) {
    // O perfil admin é do fornecedor (licença): quem gerencia usuários no
    // cliente não promove ninguém a admin nem mexe na conta de um admin.
    if (dto.role === 'admin' || (await this.usuarios.porId(id)).perfil === 'admin') {
      exigirAdmin(ator);
    }
    return this.usuarios.atualizar(id, dto, ator.id === id ? ator.sid : undefined);
  }

  @Put(':id/permissions')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_GERENCIAR)
  @ApiOperation({
    summary: 'Grava a lista completa de permissões da conta (estado dos checkboxes).',
  })
  async permissoes(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetPermissionsDto,
    @UsuarioLogado() ator: Sessao,
  ) {
    if ((await this.usuarios.porId(id)).perfil === 'admin') exigirAdmin(ator);
    return this.usuarios.definirPermissoes(id, dto.permissoes);
  }
}

/** Check-ins, fotos e fichas de visita — o que o painel exibe. */
@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin')
export class AdminPanelController {
  constructor(
    private readonly painel: AdminPanelService,
    private readonly fichasService: AdminFichasService,
  ) {}

  @Get('permissions')
  @Autenticado()
  @ApiOperation({
    summary: 'Catálogo de permissões e o conjunto padrão de cada perfil.',
  })
  catalogo() {
    return { areas: CATALOGO_PERMISSOES, perfis: PERMISSOES_DO_PERFIL };
  }

  @Get('geocoding/uso')
  @Autenticado()
  @ApiOperation({
    summary: 'Consultas ao Google Geocoding no mês contra a cota grátis.',
  })
  async usoGeocoding() {
    return this.painel.usoGeocoding();
  }

  @Get('checkins')
  @RequirePermission(PERMISSOES.ADMIN_CHECKINS_VER)
  @ApiOperation({
    summary: 'Check-ins de todos os vendedores, com a foto da fachada.',
  })
  async checkins(@Query() query: ListAdminCheckinsDto) {
    return this.painel.checkins(query);
  }

  @Get('checkins/export')
  @RequirePermission(PERMISSOES.ADMIN_CHECKINS_VER)
  @ApiOperation({
    summary: 'Exporta todos os check-ins em planilha Excel (.xlsx).',
  })
  async exportarCheckins(
    @Query() query: ListAdminCheckinsDto,
    @Res() res: Response,
  ) {
    const { buffer, nome } = await this.painel.exportarCheckinsExcel({
      codvend: query.codvend,
      de: query.de,
      ate: query.ate,
      cliente: query.cliente,
      vendedor: query.vendedor,
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.end(buffer);
  }

  @Get('checkouts')
  @RequirePermission(PERMISSOES.ADMIN_CHECKINS_VER)
  @ApiOperation({
    summary: 'Check-outs de todos os vendedores (Postgres local), com busca e paginação.',
  })
  async checkouts(@Query() query: ListAdminCheckinsDto) {
    return this.painel.checkouts(query);
  }

  @Get('checkouts/export')
  @RequirePermission(PERMISSOES.ADMIN_CHECKINS_VER)
  @ApiOperation({
    summary: 'Exporta todos os check-outs em planilha Excel (.xlsx).',
  })
  async exportarCheckouts(
    @Query() query: ListAdminCheckinsDto,
    @Res() res: Response,
  ) {
    const { buffer, nome } = await this.painel.exportarCheckoutsExcel({
      codvend: query.codvend,
      de: query.de,
      ate: query.ate,
      cliente: query.cliente,
      vendedor: query.vendedor,
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.end(buffer);
  }

  @Get('checkins/:codchk/foto')
  @RequirePermission(PERMISSOES.ADMIN_CHECKINS_VER)
  @ApiOperation({ summary: 'O arquivo da foto da fachada do check-in.' })
  async checkinFoto(
    @Param('codchk', ParseIntPipe) codchk: number,
    @Res() res: Response,
  ) {
    const { mime, conteudo } = await this.painel.fotoCheckin(codchk);
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    conteudo.pipe(res);
  }

  @Get('checkins/:codchk')
  @RequirePermission(PERMISSOES.ADMIN_CHECKINS_VER)
  @ApiOperation({ summary: 'Um check-in com a foto e o EXIF cru.' })
  async checkin(@Param('codchk', ParseIntPipe) codchk: number) {
    return this.painel.checkin(codchk);
  }

  @Get('visit-registrations')
  @RequirePermission(PERMISSOES.ADMIN_FICHAS_VER)
  @ApiOperation({ summary: 'Fichas de visita de todos os vendedores, com a contagem de fotos.' })
  async fichas(@Query() query: ListAdminFichasDto) {
    return this.fichasService.fichas(query);
  }

  @Get('visit-registrations/:id')
  @RequirePermission(PERMISSOES.ADMIN_FICHAS_VER)
  @ApiOperation({ summary: 'Uma ficha com as fotos.' })
  async ficha(@Param('id', ParseIntPipe) id: number) {
    return this.fichasService.ficha(id);
  }
}

function exigirAdmin(ator: Sessao | undefined) {
  if (ator?.perfil !== 'admin') {
    throw new ForbiddenException('Só um administrador cria ou altera conta de administrador.');
  }
}
