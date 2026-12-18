import { Module } from '@nestjs/common';
import { CheckinStore } from '../checkin/checkin.store';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { MetasController } from './metas.controller';
import { MetasService } from './metas.service';
import { PainelErpService } from './painel-erp.service';
import { OrderModule } from '../order/order.module';
import { PrismaModule } from '../../prisma/prisma.module';

/** Painel do vendedor e da empresa: ERP pela API Gateway (módulo global), metas no B2B. */
@Module({
  imports: [PrismaModule, OrderModule],
  controllers: [DashboardController, MetasController],
  providers: [DashboardService, CheckinStore, MetasService, PainelErpService],
})
export class DashboardModule {}
