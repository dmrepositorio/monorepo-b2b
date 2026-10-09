import { Module } from '@nestjs/common';
import { CarrierController } from './carrier.controller';
import { SankhyaModule } from '../sankhya/sankhya.module';

@Module({
  imports: [SankhyaModule],
  controllers: [CarrierController],
})
export class CarrierModule {}
