import { Module } from '@nestjs/common';
import { CustomerModule } from '../customer/customer.module';
import { UserController } from './user.controller';
import { UserService } from './user.service';
import { RegisterScanDetector } from './register-scan-detector.service';
import { MailModule } from '../mail/mail.module';

@Module({
  imports: [CustomerModule, MailModule],
  controllers: [UserController],
  providers: [UserService, RegisterScanDetector],
})
export class UserModule {}
