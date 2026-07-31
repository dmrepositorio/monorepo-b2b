import { Module } from '@nestjs/common';
import { CustomerController } from './customer.controller';
import { CustomerService } from './customer.service';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [SankhyaModule, AuthModule],
  controllers: [CustomerController],
  providers: [CustomerService],
  exports: [CustomerService],
})
export class CustomerModule {}
