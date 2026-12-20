import { Module } from '@nestjs/common';
import { ProductImageModule } from '../product-image/product-image.module';
import { ComercialErpModule } from '../erp-gateway/comercial-erp.module';
import { NegotiationModule } from '../negotiation/negotiation.module';
import { OrderModule } from '../order/order.module';
import { OrcamentoController } from './orcamento.controller';
import { OrcamentoService } from './orcamento.service';

/** Orçamento do B2B (PDF): dados do ERP pela API Gateway, nada gravado no ERP. */
@Module({
  imports: [ProductImageModule, ComercialErpModule, NegotiationModule, OrderModule],
  controllers: [OrcamentoController],
  providers: [OrcamentoService],
  exports: [OrcamentoService],
})
export class OrcamentoModule {}
