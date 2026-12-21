import { Controller, Get, Optional, Query } from '@nestjs/common';
import { ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { Allow, IsInt, IsOptional, Min } from 'class-validator';
import { DashboardService } from './dashboard.service';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { AcessoService } from '../../common/auth/acesso.service';
import { ExigeRecurso } from '../../common/licenca/recurso.decorator';
import { RECURSOS } from '../../common/licenca/recursos.catalog';
import { LicencaService } from '../../common/licenca/licenca.service';

class MetaDto {
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  seller_id!: number;
}

class SellerDashboardDto extends MetaDto {
  @ApiPropertyOptional({
    description:
      'Mês de referência no formato AAAA-MM (últimos 12 meses). Opcional; sem ele retorna o mês corrente.',
    example: '2026-11',
  })
  @IsOptional()
  @Allow()
  mes?: string;
}

class MetasDoMesDto {
  /** Validado no serviço, para responder 400 como o `mes` do painel. */
  @ApiPropertyOptional({ example: '2025-06', description: 'Mês (AAAA-MM), obrigatório.' })
  @Allow()
  mes?: string;
}

class CompanyDto {
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  customer_id!: number;
}

@ApiTags('dashboard')
@RequirePermission(PERMISSOES.DASHBOARD_VER)
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly dashboardService: DashboardService,
    private readonly acesso: AcessoService,
    @Optional() private readonly licenca?: LicencaService,
  ) {}

  @Get('company')
  @ApiOperation({ summary: 'Painel da empresa: compras, pedidos e crédito.' })
  async company(@Query() query: CompanyDto, @UsuarioLogado() usuario: Sessao) {
    return this.dashboardService.resumoEmpresa(
      await this.acesso.cliente(usuario, query.customer_id),
    );
  }

  @Get('metas')
  @ExigeRecurso(RECURSOS.METAS)
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_VER)
  @ApiOperation({
    summary:
      'Metas do mês (mes=AAAA-MM) por vendedor, lidas do Sankhya (TGFMET). O cadastro é feito no ERP.',
  })
  async metas(@Query() query: MetasDoMesDto) {
    return this.dashboardService.metasDoMes(query.mes);
  }

  @Get('goal')
  @ExigeRecurso(RECURSOS.METAS)
  @ApiOperation({ summary: 'Meta (TGFMET do Sankhya) e realizado do mês (vendas no ERP).' })
  async goal(@Query() query: MetaDto, @UsuarioLogado() usuario: Sessao) {
    return this.dashboardService.metaDoMes(this.acesso.vendedor(usuario, query.seller_id));
  }

  @Get('seller')
  @ApiOperation({
    summary:
      'Home e relatório do vendedor: meta, visitas agendadas, checkups e follow-ups (aceita mes=AAAA-MM opcional).',
  })
  async seller(
    @Query() query: SellerDashboardDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    const semMeta = this.licenca ? !(await this.licenca.ligado(RECURSOS.METAS)) : false;
    return this.dashboardService.resumoVendedor(
      this.acesso.vendedor(usuario, query.seller_id),
      query.mes,
      { semMeta },
    );
  }
}
