import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TokenService, limitesSessao } from './token.service';
import { SessionGuard } from './session.guard';

/**
 * Sessão por token.
 *
 * Global porque o guard entra como APP_GUARD e qualquer módulo que emita
 * token (login do app, login do painel) precisa do TokenService.
 */
@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET?.trim();

        // Derrubar o boot é de propósito. Sem segredo o `jsonwebtoken` assina
        // com string vazia, e qualquer um forjaria um token de admin — falha
        // que não aparece em teste nenhum, só no dia do vazamento.
        if (!secret) {
          throw new Error(
            'JWT_SECRET não configurado no .env — sem ele o token de sessão ' +
              'seria forjável.',
          );
        }

        // Quem manda no prazo é a linha de `user_sessions`; a validade do JWT
        // é o mesmo teto, só para o token não sobreviver à tabela.
        const expiresIn = Math.floor(limitesSessao().maxima / 1000);

        return { secret, signOptions: { expiresIn } };
      },
    }),
  ],
  providers: [TokenService, SessionGuard],
  exports: [TokenService, SessionGuard],
})
export class SessionModule {}
