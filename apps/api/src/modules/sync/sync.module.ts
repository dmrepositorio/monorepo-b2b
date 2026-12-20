import { Module } from '@nestjs/common';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';
import { CatalogoErpModule } from '../catalogo-erp/catalogo-erp.module';
import { CarrierModule } from '../carrier/carrier.module';

@Module({
  imports: [CatalogoErpModule, CarrierModule],
  controllers: [SyncController],
  providers: [SyncService],
})
export class SyncModule {}
