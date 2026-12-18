import { Module } from '@nestjs/common';
import { NegotiationController } from './negotiation.controller';
import { CondicoesPagamentoController } from './condicoes-pagamento.controller';
import { NegotiationService } from './negotiation.service';
import { PrismaModule } from '../../prisma/prisma.module';
import { ComercialErpModule } from '../erp-gateway/comercial-erp.module';

@Module({
  imports: [PrismaModule, ComercialErpModule],
  controllers: [NegotiationController, CondicoesPagamentoController],
  providers: [NegotiationService],
  exports: [NegotiationService],
})
export class NegotiationModule {}
