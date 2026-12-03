import { Module } from '@nestjs/common';
import { CustomerModule } from '../customer/customer.module';
import { UserController } from './user.controller';
import { UserService } from './user.service';
import { RegisterScanDetector } from './register-scan-detector.service';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { MailModule } from '../mail/mail.module';

@Module({
  imports: [CustomerModule, SankhyaModule, MailModule],
  controllers: [UserController],
  providers: [UserService, RegisterScanDetector],
})
export class UserModule {}
