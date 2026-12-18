import { Global, Module } from '@nestjs/common';
import { ComercialErpModule } from '../erp-gateway/comercial-erp.module';
import { ErpPainelService } from './erp-painel.service';

/**
 * Empresa padrão do ERP pelo painel. Global para a tela de configurações usar
 * sem importar; carrega o valor gravado ao subir a API.
 */
@Global()
@Module({
  imports: [ComercialErpModule],
  providers: [ErpPainelService],
  exports: [ErpPainelService],
})
export class ErpModule {}
