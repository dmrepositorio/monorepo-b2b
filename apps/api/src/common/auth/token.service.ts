import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Perfil } from '../../modules/admin/permissions.catalog';

/** O que viaja dentro do token. */
export type TokenPayload = {
  sub: number;
  perfil: Perfil;
  codvend: number | null;
};

@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  /**
   * O token leva só a identidade — nada de permissões dentro.
   *
   * Permissão gravada no token só mudaria no login seguinte: o gestor
   * desmarcaria um item no painel e o vendedor continuaria entrando na tela
   * por dias. Quem confere é o guard, lendo o banco a cada requisição.
   */
  assinar(payload: TokenPayload): string {
    return this.jwt.sign(payload);
  }

  verificar(token: string): TokenPayload {
    return this.jwt.verify<TokenPayload>(token);
  }
}
