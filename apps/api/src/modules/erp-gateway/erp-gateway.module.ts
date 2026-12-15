import { Global, Module } from '@nestjs/common';
import { GatewayClient } from './gateway.client';
import { GatewayPainelService } from './gateway-painel.service';

/**
 * API Gateway REST do Sankhya: cliente HTTP e credenciais pelo painel.
 * Global para os adaptadores e a tela de configurações usarem sem importar.
 */
@Global()
@Module({
  providers: [GatewayClient, GatewayPainelService],
  exports: [GatewayClient, GatewayPainelService],
})
export class ErpGatewayModule {}
