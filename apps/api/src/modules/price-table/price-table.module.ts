import { Module } from '@nestjs/common';
import { PriceTableController } from './price-table.controller';
import { PriceTableService } from './price-table.service';
import { SankhyaModule } from '../sankhya/sankhya.module';

@Module({
  imports: [SankhyaModule],
  controllers: [PriceTableController],
  providers: [PriceTableService],
})
export class PriceTableModule {}
