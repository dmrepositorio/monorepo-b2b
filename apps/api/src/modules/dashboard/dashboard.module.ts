import { Module } from '@nestjs/common';
import { CheckinStore } from '../checkin/checkin.store';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { PainelErpService } from './painel-erp.service';
import { OrderModule } from '../order/order.module';
import { PrismaModule } from '../../prisma/prisma.module';

/** Painel do vendedor e da empresa: ERP pela API Gateway (módulo global), metas da TGFMET. */
@Module({
  imports: [PrismaModule, OrderModule],
  controllers: [DashboardController],
  providers: [DashboardService, CheckinStore, PainelErpService],
})
export class DashboardModule {}
