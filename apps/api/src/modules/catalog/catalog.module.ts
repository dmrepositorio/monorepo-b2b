import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { SankhyaModule } from '../sankhya/sankhya.module';

@Module({
  imports: [SankhyaModule],
  controllers: [CatalogController],
  providers: [CatalogService],
})
export class CatalogModule {}
