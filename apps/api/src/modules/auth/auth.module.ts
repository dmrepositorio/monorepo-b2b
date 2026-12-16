import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginLockoutService } from './login-lockout.service';
import { UserPayloadBuilder } from './user-payload.builder';
import { SankhyaModule } from '../sankhya/sankhya.module';
import { MailModule } from '../mail/mail.module';
import { VendedorAcessoService } from './vendedor-acesso.service';
import {
  VendedorAcessoAdminController,
  VendedorAcessoController,
} from './vendedor-acesso.controller';

@Module({
  imports: [SankhyaModule, MailModule],
  controllers: [AuthController, VendedorAcessoController, VendedorAcessoAdminController],
  providers: [AuthService, LoginLockoutService, UserPayloadBuilder, VendedorAcessoService],
  exports: [UserPayloadBuilder],
})
export class AuthModule {}
