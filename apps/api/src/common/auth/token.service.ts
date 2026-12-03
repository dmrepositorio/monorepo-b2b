import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** Prazos da sessão, em ms. Valor inválido no .env cai no padrão. */
export function limitesSessao() {
  const minutos = Number(process.env.SESSAO_INATIVIDADE_MIN) || 60;
  const horas = Number(process.env.SESSAO_MAXIMA_HORAS) || 24;
  return { inatividade: minutos * 60_000, maxima: horas * 3_600_000 };
}

/** O que a sessão viva devolve a cada requisição. */
export type SessaoValida = {
  sid: string;
  userId: number;
  /** Vendedor fixado no login; é o CODVEND dos pedidos desta sessão. */
  codvend: number | null;
  /** Empresa fixada no login (`user_sessions.dados.empresa.codemp`). */
  codemp?: number | null;
};

function hash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class TokenService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Abre a sessão no banco e devolve o token dela.
   *
   * O token é só um identificador aleatório (256 bits): não carrega perfil,
   * vendedor nem permissão — tudo isso fica na linha de `user_sessions` e o
   * guard relê a cada requisição. No banco vai só o hash.
   *
   * `dados` é o retorno do login, que a loja lê de volta em /gateway/sessao.
   */
  async assinar(
    userId: number | bigint,
    codvend: number | null,
    dados?: Record<string, unknown>,
  ): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const agora = new Date();
    await this.prisma.user_sessions.create({
      // Datas vindas daqui e não do DEFAULT NOW(): o guard compara com o
      // relógio da API, e o fuso do Postgres pode ser outro.
      data: {
        id: randomUUID(),
        user_id: BigInt(userId),
        created_at: agora,
        last_used_at: agora,
        codvend,
        token_hash: hash(token),
        dados: dados ? (dados as Prisma.InputJsonValue) : Prisma.JsonNull,
      },
    });
    return token;
  }

  /**
   * Renova a sessão se ela ainda vale. Nulo = token desconhecido, expirado ou
   * encerrado.
   *
   * Conferir e renovar no mesmo UPDATE: duas requisições juntas não
   * ressuscitam uma sessão que acabou de vencer.
   */
  async renovar(token: string): Promise<SessaoValida | null> {
    if (!token) return null;

    const agora = Date.now();
    const { inatividade, maxima } = limitesSessao();
    try {
      const linha = await this.prisma.user_sessions.update({
        where: {
          token_hash: hash(token),
          ended_at: null,
          last_used_at: { gt: new Date(agora - inatividade) },
          created_at: { gt: new Date(agora - maxima) },
        },
        data: { last_used_at: new Date(agora) },
        select: { id: true, user_id: true, codvend: true, dados: true },
      });
      const rawCodemp = Number(
        (linha.dados as Record<string, any> | null)?.empresa?.codemp,
      );
      const codemp =
        Number.isInteger(rawCodemp) && rawCodemp > 0 ? rawCodemp : null;
      return {
        sid: linha.id,
        userId: Number(linha.user_id),
        codvend: linha.codvend,
        codemp,
      };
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

  /** O retorno do login guardado na sessão (o que a loja mostra). */
  async dados(sid: string): Promise<Record<string, any> | null> {
    const linha = await this.prisma.user_sessions.findUnique({
      where: { id: sid },
      select: { dados: true },
    });
    return (linha?.dados as Record<string, any> | null) ?? null;
  }

  /** Troca um campo de `dados` (ex.: o cliente que o vendedor atende). */
  async gravarDados(
    sid: string,
    campo: string,
    valor: unknown,
  ): Promise<Record<string, any>> {
    const novos = { ...((await this.dados(sid)) ?? {}), [campo]: valor };
    await this.prisma.user_sessions.update({
      where: { id: sid },
      data: { dados: novos as Prisma.InputJsonValue },
    });
    return novos;
  }
}
