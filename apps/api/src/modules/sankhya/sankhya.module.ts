import { Module } from '@nestjs/common';
import { SankhyaService } from './sankhya.service';
import { SankhyaRepository } from './sankhya.repository';

@Module({
  providers: [SankhyaService, SankhyaRepository],
  exports: [SankhyaService, SankhyaRepository],
})
export class SankhyaModule {}
