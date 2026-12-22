import { Global, Module } from '@nestjs/common';
import { TokenService } from './token.service';
import { SessionGuard } from './session.guard';
import { AcessoService } from './acesso.service';
import { LicencaService } from '../licenca/licenca.service';

/**
 * Sessão por token opaco e autorização por objeto.
 *
 * Global porque o guard entra como APP_GUARD, qualquer módulo que emita
 * token (login do app, login do painel) precisa do TokenService, e toda rota
 * que recebe pedido/cliente/vendedor confere o dono no AcessoService (que lê
 * o ERP pela API Gateway, módulo global).
 */
@Global()
@Module({
  providers: [TokenService, SessionGuard, AcessoService, LicencaService],
  exports: [TokenService, SessionGuard, AcessoService, LicencaService],
})
export class SessionModule {}
