import { Module } from '@nestjs/common';
import { OrcamentoAgenteController } from './orcamento-agente.controller';
import { OrcamentoAgenteService } from './orcamento-agente.service';
import { OpenRouterClient } from './openrouter.client';
import { ProductModule } from '../product/product.module';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { SettingsModule } from '../settings/settings.module';

@Module({
  imports: [ProductModule, SankhyaModule, SettingsModule],
  controllers: [OrcamentoAgenteController],
  providers: [OrcamentoAgenteService, OpenRouterClient],
})
export class OrcamentoAgenteModule {}
