import { Module } from '@nestjs/common';
import { CompanyController } from './company.controller';
import { CompanyService } from './company.service';
import { ComercialErpModule } from '../erp-gateway/comercial-erp.module';

@Module({
  imports: [ComercialErpModule],
  controllers: [CompanyController],
  providers: [CompanyService],
})
export class CompanyModule {}
