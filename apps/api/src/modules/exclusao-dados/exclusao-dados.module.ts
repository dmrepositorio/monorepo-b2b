import { Module } from '@nestjs/common';
import { ExclusaoDadosController } from './exclusao-dados.controller';
import { ExclusaoDadosService } from './exclusao-dados.service';

@Module({
  controllers: [ExclusaoDadosController],
  providers: [ExclusaoDadosService],
})
export class ExclusaoDadosModule {}
