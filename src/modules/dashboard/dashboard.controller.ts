import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { DashboardService } from './dashboard.service';

class MetaDto {
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  seller_id!: number;
}

@ApiTags('dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('goal')
  @ApiOperation({ summary: 'Meta e realizado do mês (AD_INFGERVENDIA).' })
  async goal(@Query() query: MetaDto) {
    return this.dashboardService.metaDoMes(query.seller_id);
  }
}
