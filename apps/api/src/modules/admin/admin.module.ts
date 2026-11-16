import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { StorageService } from '../checkin/storage.service';
import { opcoesStorageCadastroVisita } from '../visit-registration/visit-registration.module';
import {
  AdminAuthController,
  AdminPanelController,
  AdminUserController,
} from './admin.controller';
import { AdminUserService } from './admin-user.service';
import {
  AdminPanelService,
  STORAGE_CHECKIN,
  STORAGE_FICHA,
} from './admin-panel.service';

@Module({
  imports: [PrismaModule, SankhyaModule, SettingsModule],
  controllers: [AdminAuthController, AdminUserController, AdminPanelController],
  providers: [
    AdminUserService,
    AdminPanelService,
    // As duas instâncias são montadas na mão porque o painel precisa dos dois
    // buckets ao mesmo tempo — e o token STORAGE_OPTIONS só configura uma por
    // módulo. `new` direto porque o StorageService não tem dependência
    // injetada: ele só lê a configuração que recebe.
    {
      provide: STORAGE_CHECKIN,
      useFactory: () => new StorageService(),
    },
    {
      provide: STORAGE_FICHA,
      useFactory: () => new StorageService(opcoesStorageCadastroVisita()),
    },
  ],
})
export class AdminModule {}
