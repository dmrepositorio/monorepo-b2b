import { Module } from '@nestjs/common';
import { ProductImageModule } from '../product-image/product-image.module';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { OrcamentoController } from './orcamento.controller';
import { OrcamentoService } from './orcamento.service';

@Module({
  imports: [SankhyaModule, ProductImageModule],
  controllers: [OrcamentoController],
  providers: [OrcamentoService],
  exports: [OrcamentoService],
})
export class OrcamentoModule {}
