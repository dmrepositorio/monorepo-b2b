import { Module } from '@nestjs/common';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';
import { CatalogoErpModule } from '../catalogo-erp/catalogo-erp.module';

@Module({
  imports: [CatalogoErpModule],
  controllers: [SyncController],
  providers: [SyncService],
})
export class SyncModule {}
