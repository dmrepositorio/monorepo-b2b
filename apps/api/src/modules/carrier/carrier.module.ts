import { Module } from '@nestjs/common';
import { CarrierController, FreteErpController } from './carrier.controller';
import { FreteService } from './frete.service';
import { ComercialErpModule } from '../erp-gateway/comercial-erp.module';
import { FreteErpService } from '../erp-gateway/frete-erp.service';

/** Transportadoras e frete pelas tabelas de cálculo de frete do ERP (API Gateway). */
@Module({
  imports: [ComercialErpModule],
  controllers: [FreteErpController, CarrierController],
  providers: [FreteService, FreteErpService],
  exports: [FreteService],
})
export class CarrierModule {}
