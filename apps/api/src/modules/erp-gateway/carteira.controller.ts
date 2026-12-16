import { Body, Controller, Get, Param, ParseIntPipe, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { ClientesErpService } from './clientes-erp.service';

export class CarteiraVendedorDto {
  @IsBoolean({ message: 'todos_clientes deve ser verdadeiro ou falso' })
  todos_clientes!: boolean;
}

/** Carteira dos vendedores: quem vê todos os clientes além da própria carteira. */
@ApiTags('erp')
@ApiBearerAuth()
@Controller('erp')
export class CarteiraController {
  constructor(private readonly clientes: ClientesErpService) {}

  @Get('carteira')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_VER)
  @ApiOperation({
    summary: 'Vendedores com "vê todos os clientes" e se a busca de clientes já é pela API Gateway.',
  })
  async carteira() {
    return {
      em_uso: this.clientes.emUso(),
      todos_clientes: await this.clientes.vendedoresComTodos(),
    };
  }

  @Put('carteira/:codvend')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_GERENCIAR)
  @ApiOperation({ summary: 'Libera (ou não) todos os clientes para o vendedor.' })
  async definir(
    @Param('codvend', ParseIntPipe) codvend: number,
    @Body() body: CarteiraVendedorDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.clientes.definirTodos(codvend, body.todos_clientes, usuario?.id ?? null);
  }
}
