import { Global, Module } from '@nestjs/common';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { ErpPainelService } from './erp-painel.service';

/**
 * Integração com o ERP pelo painel. Global para a tela de configurações usar
 * sem importar o Sankhya; carrega a configuração gravada ao subir a API.
 */
@Global()
@Module({
  imports: [SankhyaModule],
  providers: [ErpPainelService],
  exports: [ErpPainelService],
})
export class ErpModule {}
