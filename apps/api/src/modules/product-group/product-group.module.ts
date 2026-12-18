import { Module } from '@nestjs/common';
import { ProductGroupController } from './product-group.controller';
import { ProductGroupService } from './product-group.service';
import { CatalogoErpModule } from '../catalogo-erp/catalogo-erp.module';

@Module({
  imports: [CatalogoErpModule],
  controllers: [ProductGroupController],
  providers: [ProductGroupService],
})
export class ProductGroupModule {}
