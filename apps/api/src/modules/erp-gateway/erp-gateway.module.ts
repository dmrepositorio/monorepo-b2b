import { Global, Module } from '@nestjs/common';
import { CarteiraController } from './carteira.controller';
import { ClientesErpService } from './clientes-erp.service';
import { GatewayClient } from './gateway.client';
import { GatewayPainelService } from './gateway-painel.service';
import { LoadRecordsService } from './load-records.service';
import { VendedoresGatewayController } from './vendedores-gateway.controller';
import { VendedoresGatewayService } from './vendedores-gateway.service';

/**
 * API Gateway REST do Sankhya: cliente HTTP, credenciais pelo painel e
 * espelho dos vendedores e leitura de clientes (loadRecords).
 * Global para os adaptadores e a tela de configurações usarem sem importar.
 */
@Global()
@Module({
  controllers: [VendedoresGatewayController, CarteiraController],
  providers: [
    GatewayClient,
    GatewayPainelService,
    VendedoresGatewayService,
    LoadRecordsService,
    ClientesErpService,
  ],
  exports: [
    GatewayClient,
    GatewayPainelService,
    VendedoresGatewayService,
    LoadRecordsService,
    ClientesErpService,
  ],
})
export class ErpGatewayModule {}
