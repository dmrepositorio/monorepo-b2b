import { Module } from '@nestjs/common';
import { CheckinStore } from '../checkin/checkin.store';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { PrismaModule } from '../../prisma/prisma.module';

@Module({
  imports: [SankhyaModule, PrismaModule],
  controllers: [DashboardController],
  providers: [DashboardService, CheckinStore],
})
export class DashboardModule {}
