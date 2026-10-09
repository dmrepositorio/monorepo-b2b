import { Module } from '@nestjs/common';
import { VisitRegistrationController } from './visit-registration.controller';
import { VisitRegistrationService } from './visit-registration.service';
import {
  STORAGE_OPTIONS,
  StorageOptions,
  StorageService,
} from '../checkin/storage.service';
import { PrismaModule } from '../../prisma/prisma.module';

/**
 * Bucket e credencial das fotos do cadastro de visita.
 *
 * Exportado porque o painel de admin também mostra estas fotos e precisa
 * apontar para o mesmo lugar — repetir os nomes das variáveis lá deixaria os
 * dois fora de sincronia no dia em que o bucket mudar.
 */
export const opcoesStorageCadastroVisita = (): StorageOptions => ({
  bucket: process.env.MINIO_BUCKET_CADASTRO_VISITA,
  accessKey: process.env.MINIO_ACCESS_KEY_CADASTRO_VISITA,
  secretKey: process.env.MINIO_SECRET_KEY_CADASTRO_VISITA,
});

@Module({
  imports: [PrismaModule],
  controllers: [VisitRegistrationController],
  providers: [
    VisitRegistrationService,
    // Bucket destas fotos, no mesmo MinIO do check-in, com a service account
    // dele — no MinIO cada bucket tem a sua, e a do check-in não enxerga este.
    //
    // O bucket precisa existir antes: a credencial não pode criar bucket (o
    // MinIO responde "Valid and authorized credentials required" no
    // makeBucket). Faltando bucket ou credencial, o upload falha com 500 na
    // cara do vendedor, então as três variáveis andam juntas.
    {
      provide: STORAGE_OPTIONS,
      useFactory: opcoesStorageCadastroVisita,
    },
    // StorageService de novo em vez de importar o CheckinModule: assim esta
    // instância nasce apontada para o bucket acima, e importar o módulo
    // inteiro traria junto o check-in e o Sankhya, que este cadastro não usa.
    StorageService,
  ],
})
export class VisitRegistrationModule {}
