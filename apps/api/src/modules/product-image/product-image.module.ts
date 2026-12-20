import { Module } from '@nestjs/common';
import { ErpFotosService } from './erp-fotos.service';
import { ProductImageController } from './product-image.controller';
import { ProductImageService } from './product-image.service';

@Module({
  controllers: [ProductImageController],
  providers: [ProductImageService, ErpFotosService],
  exports: [ProductImageService],
})
export class ProductImageModule {}
