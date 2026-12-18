import { Module } from '@nestjs/common';
import { ComercialErpService } from './comercial-erp.service';

/**
 * Leituras comerciais do ERP pela API Gateway (negociações, transportadoras,
 * empresas, dados do orçamento). Módulo próprio para não mexer no
 * ErpGatewayModule global; o GatewayClient e o LoadRecordsService vêm dele.
 */
@Module({
  providers: [ComercialErpService],
  exports: [ComercialErpService],
})
export class ComercialErpModule {}
