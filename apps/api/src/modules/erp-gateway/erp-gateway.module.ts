import { Global, Module } from '@nestjs/common';
import { GatewayClient } from './gateway.client';
import { GatewayPainelService } from './gateway-painel.service';
import { VendedoresGatewayController } from './vendedores-gateway.controller';
import { VendedoresGatewayService } from './vendedores-gateway.service';

/**
 * API Gateway REST do Sankhya: cliente HTTP, credenciais pelo painel e
 * espelho dos vendedores.
 * Global para os adaptadores e a tela de configurações usarem sem importar.
 */
@Global()
@Module({
  controllers: [VendedoresGatewayController],
  providers: [GatewayClient, GatewayPainelService, VendedoresGatewayService],
  exports: [GatewayClient, GatewayPainelService, VendedoresGatewayService],
})
export class ErpGatewayModule {}
