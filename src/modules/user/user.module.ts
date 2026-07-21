import { Module } from '@nestjs/common';
import { UserController } from './user.controller';
import { UserService } from './user.service';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { MailModule } from '../mail/mail.module';

@Module({
  imports: [SankhyaModule, MailModule],
  controllers: [UserController],
  providers: [UserService],
})
export class UserModule {}
