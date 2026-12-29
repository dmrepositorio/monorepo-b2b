import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { StorageService } from '../checkin/storage.service';
import { CheckinStore } from '../checkin/checkin.store';
import { ArmazenamentoConfigService } from '../armazenamento/armazenamento-config.service';
import { opcoesStorageCadastroVisita } from '../visit-registration/visit-registration.module';
import {
  AdminAuthController,
  AdminPanelController,
  AdminUserController,
} from './admin.controller';
import { AdminUserService } from './admin-user.service';
import { LicencaController } from './licenca.controller';
import {
  AdminPanelService,
  STORAGE_CHECKIN,
  STORAGE_FICHA,
} from './admin-panel.service';
import { AdminFichasService } from './admin-fichas.service';

@Module({
  imports: [PrismaModule, SettingsModule],
  controllers: [AdminAuthController, AdminUserController, AdminPanelController, LicencaController],
  providers: [
    AdminUserService,
    AdminPanelService,
    AdminFichasService,
    CheckinStore,
    // As duas instâncias são montadas na mão porque o painel precisa dos dois
    // buckets ao mesmo tempo — e o token STORAGE_OPTIONS só configura uma por
    // módulo. A conexão vem da integração de armazenamento, a mesma das duas.
    {
      provide: STORAGE_CHECKIN,
      inject: [ArmazenamentoConfigService],
      useFactory: (a: ArmazenamentoConfigService) => new StorageService(a),
    },
    {
      provide: STORAGE_FICHA,
      inject: [ArmazenamentoConfigService],
      useFactory: (a: ArmazenamentoConfigService) =>
        new StorageService(a, opcoesStorageCadastroVisita()),
    },
  ],
})
export class AdminModule {}
