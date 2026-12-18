import { Module } from '@nestjs/common';
import { CarrierController } from './carrier.controller';
import { RegrasFreteController } from './regras-frete.controller';
import { FreteService } from './frete.service';
import { PrismaModule } from '../../prisma/prisma.module';
import { ComercialErpModule } from '../erp-gateway/comercial-erp.module';

/** Transportadoras do ERP (API Gateway) e regras de frete do B2B. */
@Module({
  imports: [PrismaModule, ComercialErpModule],
  controllers: [CarrierController, RegrasFreteController],
  providers: [FreteService],
  exports: [FreteService],
})
export class CarrierModule {}
