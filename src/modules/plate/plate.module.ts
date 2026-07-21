import { Module } from '@nestjs/common';
import { PlateController } from './plate.controller';
import { PlateService } from './plate.service';

@Module({
  controllers: [PlateController],
  providers: [PlateService],
  exports: [PlateService],
})
export class PlateModule {}
