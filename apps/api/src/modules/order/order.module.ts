import { Module } from '@nestjs/common';
import { OrderController } from './order.controller';
import { OrderService } from './order.service';
import { OrderCreateThrottlerGuard } from './order-create-throttler.guard';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { SettingsModule } from '../settings/settings.module';

@Module({
  imports: [SankhyaModule, PrismaModule, SettingsModule],
  controllers: [OrderController],
  providers: [OrderService, OrderCreateThrottlerGuard],
  exports: [OrderService],
})
export class OrderModule {}
