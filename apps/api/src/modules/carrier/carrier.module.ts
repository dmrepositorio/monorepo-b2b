import { Module } from '@nestjs/common';
import { CarrierController, FreteAdminController, FreteErpController } from './carrier.controller';
import { FreteConfigService } from './frete-config.service';
import { FreteRegrasService } from './frete-regras.service';
import { FreteService } from './frete.service';
import { CatalogoErpModule } from '../catalogo-erp/catalogo-erp.module';
import { ComercialErpModule } from '../erp-gateway/comercial-erp.module';
import { ConectoresFreteService } from './conectores-frete.service';
import { FreteErpService } from '../erp-gateway/frete-erp.service';

/**
 * Transportadoras e frete: tabelas de cálculo de frete do ERP (API Gateway),
 * simulador do Sankhya (opcional), frete próprio do B2B (reserva),
 * conectores (Melhor Envio, SuperFrete), retirada e frete a combinar.
 */
@Module({
  imports: [ComercialErpModule, CatalogoErpModule],
  controllers: [FreteErpController, FreteAdminController, CarrierController],
  providers: [FreteService, FreteErpService, FreteConfigService, FreteRegrasService, ConectoresFreteService],
  exports: [FreteService],
})
export class CarrierModule {}
