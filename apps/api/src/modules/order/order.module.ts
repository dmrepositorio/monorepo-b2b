import { Module } from '@nestjs/common';
import { OrderController } from './order.controller';
import { OrderService } from './order.service';
import { PedidoErpService } from './pedido-erp.service';
import { OrderCreateThrottlerGuard } from './order-create-throttler.guard';
import { PrismaModule } from '../../prisma/prisma.module';
import { SettingsModule } from '../settings/settings.module';
import { CatalogoErpModule } from '../catalogo-erp/catalogo-erp.module';
import { NegotiationModule } from '../negotiation/negotiation.module';

/** Pedido pela API Gateway (o ErpGatewayModule é global). */
@Module({
  imports: [PrismaModule, SettingsModule, CatalogoErpModule, NegotiationModule],
  controllers: [OrderController],
  providers: [OrderService, PedidoErpService, OrderCreateThrottlerGuard],
  exports: [OrderService, PedidoErpService],
})
export class OrderModule {}
