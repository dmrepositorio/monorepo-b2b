import { Global, Module } from '@nestjs/common';
import { ClientesEspelhoService } from './clientes-espelho.service';
import { ClientesGatewayController } from './clientes-gateway.controller';
import { ClientesGatewayService } from './clientes-gateway.service';
import { GatewayClient } from './gateway.client';
import { GatewayPainelService } from './gateway-painel.service';
import { VendedoresGatewayController } from './vendedores-gateway.controller';
import { VendedoresGatewayService } from './vendedores-gateway.service';

/**
 * API Gateway REST do Sankhya: cliente HTTP, credenciais pelo painel e
 * espelhos de vendedores e clientes.
 * Global para os adaptadores e a tela de configurações usarem sem importar.
 */
@Global()
@Module({
  controllers: [VendedoresGatewayController, ClientesGatewayController],
  providers: [
    GatewayClient,
    GatewayPainelService,
    VendedoresGatewayService,
    ClientesGatewayService,
    ClientesEspelhoService,
  ],
  exports: [
    GatewayClient,
    GatewayPainelService,
    VendedoresGatewayService,
    ClientesGatewayService,
    ClientesEspelhoService,
  ],
})
export class ErpGatewayModule {}
