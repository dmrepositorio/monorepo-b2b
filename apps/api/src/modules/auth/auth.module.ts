import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginLockoutService } from './login-lockout.service';
import { UserPayloadBuilder } from './user-payload.builder';
import { SankhyaModule } from '../sankhya/sankhya.module';

@Module({
  imports: [SankhyaModule],
  controllers: [AuthController],
  providers: [AuthService, LoginLockoutService, UserPayloadBuilder],
  exports: [UserPayloadBuilder],
})
export class AuthModule {}
