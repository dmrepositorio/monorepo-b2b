import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';

@Module({
  imports: [PrismaModule, SankhyaModule],
  controllers: [CheckoutController],
  providers: [CheckoutService],
})
export class CheckoutModule {}
