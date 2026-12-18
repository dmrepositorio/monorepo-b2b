import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { SettingsModule } from '../settings/settings.module';
import { OrderModule } from '../order/order.module';
import {
  MercadoPagoController,
  MercadoPagoWebhookController,
} from './mercadopago.controller';
import { MercadoPagoService } from './mercadopago.service';
import { MercadoPagoClient } from './mercadopago.client';
import { PciCardDataGuard } from './pci-card-data.guard';

@Module({
  imports: [PrismaModule, SettingsModule, OrderModule],
  controllers: [MercadoPagoController, MercadoPagoWebhookController],
  providers: [MercadoPagoService, MercadoPagoClient, PciCardDataGuard],
  exports: [MercadoPagoService],
})
export class MercadoPagoModule {}
