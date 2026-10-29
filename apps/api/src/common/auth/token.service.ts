import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../prisma/prisma.service';
import type { Perfil } from '../../modules/admin/permissions.catalog';

/** O que viaja dentro do token. */
export type TokenPayload = {
  sub: number;
  /** Linha de `user_sessions`. É ela que diz se o token ainda vale. */
  sid: string;
  perfil: Perfil;
  codvend: number | null;
};

/** Prazos da sessão, em ms. Valor inválido no .env cai no padrão. */
export function limitesSessao() {
  const minutos = Number(process.env.SESSAO_INATIVIDADE_MIN) || 60;
  const horas = Number(process.env.SESSAO_MAXIMA_HORAS) || 24;
  return { inatividade: minutos * 60_000, maxima: horas * 3_600_000 };
}

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Abre a sessão no banco e devolve o token dela.
   *
   * O token leva só a identidade — nada de permissões dentro.
   *
   * Permissão gravada no token só mudaria no login seguinte: o gestor
   * desmarcaria um item no painel e o vendedor continuaria entrando na tela
   * por dias. Quem confere é o guard, lendo o banco a cada requisição.
   */
  async assinar(payload: Omit<TokenPayload, 'sid'>): Promise<string> {
    const agora = new Date();
    const sessao = await this.prisma.user_sessions.create({
      // Datas vindas daqui e não do DEFAULT NOW(): o guard compara com o
      // relógio da API, e o fuso do Postgres pode ser outro.
      data: {
        id: randomUUID(),
        user_id: BigInt(payload.sub),
        created_at: agora,
        last_used_at: agora,
        codvend: payload.codvend,
      },
    });
    return this.jwt.sign({ ...payload, sid: sessao.id });
  }

  verificar(token: string): TokenPayload {
    return this.jwt.verify<TokenPayload>(token);
  }

  /**
   * Renova a sessão se ela ainda vale e devolve o que foi guardado no login.
   * Nulo = expirada, encerrada ou inexistente.
   *
   * Conferir e renovar no mesmo UPDATE: duas requisições juntas não
   * ressuscitam uma sessão que acabou de vencer.
   */
  async renovar(
    sid: string | undefined,
  ): Promise<{ codvend: number | null } | null> {
    // Token de antes das sessões no banco não tem `sid`; sem ele não há linha
    // a conferir.
    if (!sid) return null;

    const agora = Date.now();
    const { inatividade, maxima } = limitesSessao();
    try {
      return await this.prisma.user_sessions.update({
        where: {
          id: sid,
          ended_at: null,
          last_used_at: { gt: new Date(agora - inatividade) },
          created_at: { gt: new Date(agora - maxima) },
        },
        data: { last_used_at: new Date(agora) },
        select: { codvend: true },
      });
    } catch (err) {
      // P2025 = nenhuma linha passou nos filtros: a sessão não vale mais.
      if ((err as { code?: string })?.code === 'P2025') return null;
      throw err;
    }
  }

  async encerrar(sid: string): Promise<void> {
    if (!sid) return;
    await this.prisma.user_sessions.updateMany({
      where: { id: sid, ended_at: null },
      data: { ended_at: new Date() },
    });
  }
}
