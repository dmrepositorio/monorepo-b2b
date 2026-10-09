import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PriceTableService } from './price-table.service';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

@ApiTags('tables')
@RequirePermission(PERMISSOES.CATALOGO_VER)
@Controller('tables/price')
export class PriceTableController {
  constructor(private readonly priceTableService: PriceTableService) {}

  @Get(':codtab')
  @ApiOperation({ summary: 'Tabela de preço vigente (TGFTAB).' })
  async findByCode(@Param('codtab', ParseIntPipe) codtab: number) {
    return this.priceTableService.findByCode(codtab);
  }
}
