import { Module } from '@nestjs/common';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { ErpFotosService } from './erp-fotos.service';
import { ProductImageController } from './product-image.controller';
import { ProductImageService } from './product-image.service';

@Module({
  imports: [SankhyaModule],
  controllers: [ProductImageController],
  providers: [ProductImageService, ErpFotosService],
  exports: [ProductImageService],
})
export class ProductImageModule {}
