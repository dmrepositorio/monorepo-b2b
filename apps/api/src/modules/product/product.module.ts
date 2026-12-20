import { Module } from '@nestjs/common';
import { ProductController } from './product.controller';
import { ProductService } from './product.service';
import { CatalogoErpModule } from '../catalogo-erp/catalogo-erp.module';
import { ProductImageModule } from '../product-image/product-image.module';

@Module({
  imports: [CatalogoErpModule, ProductImageModule],
  controllers: [ProductController],
  providers: [ProductService],
  exports: [ProductService],
})
export class ProductModule {}
