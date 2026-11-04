import { Global, Module } from '@nestjs/common';
import { TokenService } from './token.service';
import { SessionGuard } from './session.guard';
import { AcessoService } from './acesso.service';
import { SankhyaModule } from '../../modules/sankhya/sankhya.module';

/**
 * Sessão por token opaco e autorização por objeto.
 *
 * Global porque o guard entra como APP_GUARD, qualquer módulo que emita
 * token (login do app, login do painel) precisa do TokenService, e toda rota
 * que recebe pedido/cliente/vendedor confere o dono no AcessoService.
 */
@Global()
@Module({
  imports: [SankhyaModule],
  providers: [TokenService, SessionGuard, AcessoService],
  exports: [TokenService, SessionGuard, AcessoService],
})
export class SessionModule {}
