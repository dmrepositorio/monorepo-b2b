import { Module } from '@nestjs/common';
import { PriceTableController } from './price-table.controller';
import { PriceTableService } from './price-table.service';
import { CatalogoErpModule } from '../catalogo-erp/catalogo-erp.module';

@Module({
  imports: [CatalogoErpModule],
  controllers: [PriceTableController],
  providers: [PriceTableService],
})
export class PriceTableModule {}
