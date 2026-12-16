import { Body, Controller, Get, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { ClientesEspelhoService } from './clientes-espelho.service';
import { ClientesGatewayService } from './clientes-gateway.service';

export class SincronizarClientesDto {
  /** true força a carga completa. */
  @IsOptional()
  @IsBoolean({ message: 'completa deve ser verdadeiro ou falso' })
  completa?: boolean;
}

export class CarteiraVendedorDto {
  @IsBoolean({ message: 'todos_clientes deve ser verdadeiro ou falso' })
  todos_clientes!: boolean;
}

/** Clientes do ERP espelhados pela API Gateway e a carteira dos vendedores. */
@ApiTags('erp')
@ApiBearerAuth()
@Controller('erp')
export class ClientesGatewayController {
  constructor(
    private readonly sync: ClientesGatewayService,
    private readonly espelho: ClientesEspelhoService,
  ) {}

  @Get('clientes/sincronizacao')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_VER)
  @ApiOperation({ summary: 'Totais do espelho de clientes e a última sincronização.' })
  async status() {
    return this.sync.ver();
  }

  @Post('clientes/sincronizacao')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_GERENCIAR)
  @ApiOperation({
    summary: 'Começa uma sincronização de clientes em segundo plano (completa: true força a carga completa).',
  })
  async sincronizar(@Body() body: SincronizarClientesDto) {
    return this.sync.iniciar(body?.completa === true);
  }

  @Get('carteira')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_VER)
  @ApiOperation({
    summary: 'Carteira por vendedor: clientes ativos (vendedor ou assessor no ERP) e quem vê todos.',
  })
  async carteira() {
    const origem = await this.espelho.emUso();
    const [totais, todos] = await Promise.all([
      origem ? this.espelho.totaisCarteira(origem) : Promise.resolve(new Map<number, number>()),
      this.espelho.vendedoresComTodos(),
    ]);
    return {
      em_uso: !!origem,
      todos_clientes: todos,
      clientes: Object.fromEntries(totais),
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
    return this.espelho.definirTodos(codvend, body.todos_clientes, usuario?.id ?? null);
  }
}
