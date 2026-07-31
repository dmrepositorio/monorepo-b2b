import { Global, Module } from '@nestjs/common';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { TokenService } from './token.service';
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

        // O tipo de `expiresIn` é o literal do `ms` ('30d', '12h', ...), que
        // uma string de variável de ambiente não satisfaz em tempo de
        // compilação. Valor inválido o próprio jsonwebtoken recusa no boot.
        const expiresIn = (process.env.JWT_EXPIRES_IN?.trim() ||
          '30d') as JwtSignOptions['expiresIn'];

        return { secret, signOptions: { expiresIn } };
      },
    }),
  ],
  providers: [TokenService, SessionGuard],
  exports: [TokenService, SessionGuard],
})
export class SessionModule {}
