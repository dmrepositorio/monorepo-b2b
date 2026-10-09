import { Module } from '@nestjs/common';
import { BannerController } from './banner.controller';
import { BannerService } from './banner.service';
import { StorageService } from '../checkin/storage.service';

@Module({
  controllers: [BannerController],
  // StorageService sem STORAGE_OPTIONS: cai no bucket padrão (MINIO_BUCKET),
  // que é o único que a credencial desta API enxerga. As artes ficam sob o
  // prefixo `banners/`.
  providers: [BannerService, StorageService],
})
export class BannerModule {}
