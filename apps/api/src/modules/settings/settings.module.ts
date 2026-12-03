import { Module } from '@nestjs/common';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';
import { StorageService } from '../checkin/storage.service';
import { NegotiationModule } from '../negotiation/negotiation.module';

@Module({
  imports: [NegotiationModule],
  controllers: [SettingsController],
  // StorageService sem STORAGE_OPTIONS: bucket padrão (MINIO_BUCKET), que é o
  // único que a credencial desta API enxerga. Os arquivos ficam em `config/`.
  providers: [SettingsService, StorageService],
  // O agente de orçamento lê a chave do OpenRouter por aqui; pedidos/pagamentos
  // leem as credenciais e CODTIPVENDA do Mercado Pago por aqui.
  exports: [SettingsService],
})
export class SettingsModule {}
