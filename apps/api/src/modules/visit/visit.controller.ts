import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { VisitService } from './visit.service';
import { CreateVisitDto, ListVisitsDto, UpdateVisitDto } from './dto/visit.dto';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { AcessoService } from '../../common/auth/acesso.service';

@ApiTags('visits')
@Controller('visits')
export class VisitController {
  constructor(
    private readonly visitService: VisitService,
    private readonly acesso: AcessoService,
  ) {}

  @RequirePermission(PERMISSOES.AGENDA_VER)
  @Get()
  @ApiOperation({ summary: 'Agenda de visitas do vendedor.' })
  async list(@Query() query: ListVisitsDto, @UsuarioLogado() usuario: Sessao) {
    const codvend = this.acesso.vendedor(usuario, query.seller_id);
    return this.visitService.findBySeller(codvend, query.status);
  }

  // Antes de :id, senão o ParseIntPipe pega "count".
  @RequirePermission(PERMISSOES.AGENDA_VER)
  @Get('count')
  @ApiOperation({ summary: 'Visitas agendadas daqui pra frente (dashboard).' })
  async count(@Query() query: ListVisitsDto, @UsuarioLogado() usuario: Sessao) {
    return this.visitService.countUpcoming(this.acesso.vendedor(usuario, query.seller_id));
  }

  // 200 em vez do 201 padrão do Nest: o app trata != 200 como erro.
  @RequirePermission(PERMISSOES.AGENDA_EDITAR)
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Agenda uma visita.' })
  async create(@Body() dto: CreateVisitDto, @UsuarioLogado() usuario: Sessao) {
    dto.seller_id = this.acesso.vendedor(usuario, dto.seller_id);
    if (dto.codparc) await this.acesso.exigirCliente(usuario, dto.codparc);
    return this.visitService.create(dto);
  }

  @RequirePermission(PERMISSOES.AGENDA_EDITAR)
  @Put(':id')
  @ApiOperation({ summary: 'Altera ou conclui/cancela uma visita.' })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateVisitDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.exigirVisita(usuario, id);
    if (dto.codparc) await this.acesso.exigirCliente(usuario, dto.codparc);
    return this.visitService.update(id, dto);
  }

  @RequirePermission(PERMISSOES.AGENDA_EDITAR)
  @Delete(':id')
  @ApiOperation({ summary: 'Exclui uma visita.' })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    await this.exigirVisita(usuario, id);
    return this.visitService.remove(id);
  }

  /** A visita é da agenda de quem está logado? */
  private async exigirVisita(usuario: Sessao, id: number) {
    if (this.acesso.backOffice(usuario)) return;
    const dono = await this.visitService.vendedorDa(id);
    if (dono !== this.acesso.vendedor(usuario)) {
      throw new ForbiddenException('Esta visita não é da sua agenda.');
    }
  }
}
