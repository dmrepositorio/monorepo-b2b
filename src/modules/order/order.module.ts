import { Module } from '@nestjs/common';
import { OrderController } from './order.controller';
import { OrderService } from './order.service';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { PrismaModule } from '../../prisma/prisma.module';

@Module({
  imports: [SankhyaModule, PrismaModule],
  controllers: [OrderController],
  providers: [OrderService],
})
export class OrderModule {}
