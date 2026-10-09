import { Module } from '@nestjs/common';
import { ProductController } from './product.controller';
import { ProductService } from './product.service';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { ProductImageModule } from '../product-image/product-image.module';

@Module({
  imports: [SankhyaModule, ProductImageModule],
  controllers: [ProductController],
  providers: [ProductService],
  exports: [ProductService],
})
export class ProductModule {}
