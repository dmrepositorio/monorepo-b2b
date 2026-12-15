import { BadRequestException, Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { FiltroVendedores, VendedoresGatewayService } from './vendedores-gateway.service';

export class SincronizarVendedoresDto {
  /** true força a carga completa. */
  @IsOptional()
  @IsBoolean({ message: 'completa deve ser verdadeiro ou falso' })
  completa?: boolean;
}

const SITUACOES = ['ativos', 'inativos', 'aviso', 'removidos', 'todos'] as const;

/** Vendedores do ERP espelhados pela API Gateway do Sankhya. */
@ApiTags('erp')
@ApiBearerAuth()
@Controller('erp/vendedores')
export class VendedoresGatewayController {
  constructor(private readonly vendedores: VendedoresGatewayService) {}

  @Get()
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_VER)
  @ApiOperation({ summary: 'Vendedores do espelho (padrão: ativos).' })
  async listar(@Query('busca') busca?: string, @Query('situacao') situacao?: string) {
    if (situacao && !SITUACOES.includes(situacao as never)) {
      throw new BadRequestException(`Situação inválida. Use: ${SITUACOES.join(', ')}.`);
    }
    return this.vendedores.listar({
      busca: busca?.slice(0, 100),
      situacao: situacao as FiltroVendedores['situacao'],
    });
  }

  @Get('sincronizacao')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_VER)
  @ApiOperation({ summary: 'Totais do espelho e a última sincronização.' })
  async status() {
    return this.vendedores.ver();
  }

  @Post('sincronizacao')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_GERENCIAR)
  @ApiOperation({ summary: 'Começa uma sincronização em segundo plano (completa: true força a carga completa).' })
  async sincronizar(@Body() body: SincronizarVendedoresDto) {
    return this.vendedores.iniciar(body?.completa === true);
  }
}
