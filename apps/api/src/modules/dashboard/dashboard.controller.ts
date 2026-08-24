import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { DashboardService } from './dashboard.service';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

class MetaDto {
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  seller_id!: number;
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
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('company')
  @ApiOperation({ summary: 'Painel da empresa: compras, pedidos e crédito.' })
  async company(@Query() query: CompanyDto) {
    return this.dashboardService.resumoEmpresa(query.customer_id);
  }

  @Get('goal')
  @ApiOperation({ summary: 'Meta e realizado do mês (AD_INFGERVENDIA).' })
  async goal(@Query() query: MetaDto) {
    return this.dashboardService.metaDoMes(query.seller_id);
  }

  @Get('seller')
  @ApiOperation({
    summary:
      'Home do vendedor: meta, visitas agendadas, checkups e follow-ups.',
  })
  async seller(@Query() query: MetaDto) {
    return this.dashboardService.resumoVendedor(query.seller_id);
  }
}
