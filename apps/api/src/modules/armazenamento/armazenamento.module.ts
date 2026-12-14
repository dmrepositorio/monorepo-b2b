import { Global, Module } from '@nestjs/common';
import { ArmazenamentoConfigService } from './armazenamento-config.service';
import { ArmazenamentoPainelService } from './armazenamento-painel.service';

/**
 * Global porque todo StorageService e o índice de fotos leem a mesma conexão,
 * e eles nascem em vários módulos.
 */
@Global()
@Module({
  providers: [ArmazenamentoConfigService, ArmazenamentoPainelService],
  exports: [ArmazenamentoConfigService, ArmazenamentoPainelService],
})
export class ArmazenamentoModule {}
