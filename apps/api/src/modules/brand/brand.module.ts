import { Module } from '@nestjs/common';
import { BrandController } from './brand.controller';
import { BrandService } from './brand.service';
import { CatalogoErpModule } from '../catalogo-erp/catalogo-erp.module';

@Module({
  imports: [CatalogoErpModule],
  controllers: [BrandController],
  providers: [BrandService],
})
export class BrandModule {}
