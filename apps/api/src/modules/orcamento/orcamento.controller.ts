import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { CreateOrcamentoDto, ListOrcamentosDto } from './dto/create-orcamento.dto';
import { OrcamentoService } from './orcamento.service';

@ApiTags('orcamentos')
@ApiBearerAuth()
@Controller('orcamentos')
export class OrcamentoController {
  constructor(private readonly service: OrcamentoService) {}

  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @Post()
  // 200 e não 201: o RestClient do app Flutter trata != 200 como erro.
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Salva o orçamento no Postgres com snapshot completo para reemissão do PDF.',
  })
  criar(@Body() body: CreateOrcamentoDto, @UsuarioLogado() usuario: Sessao) {
    return this.service.criar(body, usuario);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_VER)
  @Get()
  @ApiOperation({ summary: 'Lista os orçamentos salvos do vendedor.' })
  listar(@Query() query: ListOrcamentosDto, @UsuarioLogado() usuario: Sessao) {
    return this.service.listar(query, usuario);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_VER)
  @Get(':id')
  @ApiOperation({ summary: 'Consulta um orçamento salvo com todos os itens.' })
  consultar(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.service.consultar(id, usuario);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_VER)
  @Get(':id/pdf')
  @ApiOperation({ summary: 'Gera e devolve o PDF do orçamento de vendas.' })
  async pdf(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioLogado() usuario: Sessao,
    @Res() res: Response,
  ) {
    const { buffer, nome } = await this.service.pdf(id, usuario);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.end(buffer);
  }

  @RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
  @Delete(':id')
  @ApiOperation({ summary: 'Exclui um orçamento salvo.' })
  excluir(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.service.excluir(id, usuario);
  }
}
