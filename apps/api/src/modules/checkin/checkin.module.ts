import { Module } from '@nestjs/common';
import { CheckinController } from './checkin.controller';
import { CheckinService } from './checkin.service';
import { CheckinFotoService } from './checkin-foto.service';
import { GeocodeService } from './geocode.service';
import { CheckinStore } from './checkin.store';
import { StorageService } from './storage.service';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { SettingsModule } from '../settings/settings.module';

@Module({
  imports: [SankhyaModule, PrismaModule, SettingsModule],
  controllers: [CheckinController],
  providers: [
    CheckinService,
    CheckinStore,
    CheckinFotoService,
    GeocodeService,
    StorageService,
  ],
})
export class CheckinModule {}
