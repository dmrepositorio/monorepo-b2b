import { Module } from '@nestjs/common';
import { CarrierController, FreteAdminController, FreteErpController } from './carrier.controller';
import { FreteConfigService } from './frete-config.service';
import { FreteRegrasService } from './frete-regras.service';
import { FreteService } from './frete.service';
import { ComercialErpModule } from '../erp-gateway/comercial-erp.module';
import { FreteErpService } from '../erp-gateway/frete-erp.service';

/**
 * Transportadoras e frete: tabelas de cálculo de frete do ERP (API Gateway),
 * simulador do Sankhya (opcional) e frete próprio do B2B (reserva).
 */
@Module({
  imports: [ComercialErpModule],
  controllers: [FreteErpController, FreteAdminController, CarrierController],
  providers: [FreteService, FreteErpService, FreteConfigService, FreteRegrasService],
  exports: [FreteService],
})
export class CarrierModule {}
