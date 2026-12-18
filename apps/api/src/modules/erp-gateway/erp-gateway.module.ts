import { Global, Module } from '@nestjs/common';
import { CarteiraController } from './carteira.controller';
import { ClientesEntregaService } from './clientes-entrega.service';
import { ClientesErpService } from './clientes-erp.service';
import { ClientesGravacaoService } from './clientes-gravacao.service';
import { ContasErpService } from './contas-erp.service';
import { DatasetSaveService } from './dataset-save.service';
import { FinanceiroClienteService } from './financeiro-cliente.service';
import { GatewayClient } from './gateway.client';
import { GatewayPainelService } from './gateway-painel.service';
import { LoadRecordsService } from './load-records.service';
import { VendedoresGatewayController } from './vendedores-gateway.controller';
import { VendedoresGatewayService } from './vendedores-gateway.service';

/**
 * API Gateway REST do Sankhya: cliente HTTP, credenciais pelo painel e
 * espelho dos vendedores, leituras com filtro (loadRecords) e gravações que o
 * REST não faz (DatasetSP.save).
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
    DatasetSaveService,
    ClientesErpService,
    ClientesGravacaoService,
    ClientesEntregaService,
    FinanceiroClienteService,
    ContasErpService,
  ],
  exports: [
    GatewayClient,
    GatewayPainelService,
    VendedoresGatewayService,
    LoadRecordsService,
    DatasetSaveService,
    ClientesErpService,
    ClientesGravacaoService,
    ClientesEntregaService,
    FinanceiroClienteService,
    ContasErpService,
  ],
})
export class ErpGatewayModule {}
