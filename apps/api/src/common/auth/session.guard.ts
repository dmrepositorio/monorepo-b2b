import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { TokenService } from './token.service';
import {
  AUTENTICADO_KEY,
  PERMISSOES_KEY,
  PERMISSOES_QUALQUER_KEY,
  Sessao,
} from './session.decorator';
import type { Perfil, Permissao } from '../../modules/admin/permissions.catalog';

/**
 * Sessão e permissão.
 *
 * Só age onde a rota pediu: sem `@RequirePermission` nem `@Autenticado` ela
 * passa direto, protegida apenas pela API key como sempre foi. É o que permite
 * ligar o bloqueio rota a rota, em vez de derrubar o app inteiro de uma vez.
 *
 * As permissões são lidas do banco a cada requisição, não do token — assim
 * desmarcar um item no painel vale na chamada seguinte, e bloquear a conta
 * (`released = false`) corta o acesso sem esperar o token expirar.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const alvos = [context.getHandler(), context.getClass()];

    const exigidas =
      this.reflector.getAllAndOverride<Permissao[]>(PERMISSOES_KEY, alvos) ?? [];
    const qualquer =
      this.reflector.getAllAndOverride<Permissao[]>(
        PERMISSOES_QUALQUER_KEY,
        alvos,
      ) ?? [];
    const exigeSessao =
      this.reflector.getAllAndOverride<boolean>(AUTENTICADO_KEY, alvos) ?? false;

    if (!exigidas.length && !qualquer.length && !exigeSessao) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const sessao = await this.carregarSessao(req);

    (req as any).usuario = sessao;

    // O admin não depende de linha em user_permissions: é o papel que libera.
    // Sem isso, desmarcar a permissão errada trancaria todo mundo para fora.
    if (sessao.perfil === 'admin') return true;

    const faltando = exigidas.filter((p) => !sessao.permissoes.includes(p));

    if (faltando.length) {
      throw new ForbiddenException(
        `Seu acesso não inclui: ${faltando.join(', ')}. Fale com o administrador.`,
      );
    }

    if (
      qualquer.length &&
      !qualquer.some((p) => sessao.permissoes.includes(p))
    ) {
      throw new ForbiddenException(
        `Seu acesso não inclui: ${qualquer.join(' ou ')}. Fale com o administrador.`,
      );
    }

    return true;
  }

  private async carregarSessao(req: Request): Promise<Sessao> {
    const cabecalho = req.header('Authorization') ?? '';
    const token = cabecalho.startsWith('Bearer ')
      ? cabecalho.slice(7).trim()
      : '';

    if (!token) {
      throw new UnauthorizedException('Faça login para continuar.');
    }

    let sub: number;

    try {
      sub = this.tokens.verificar(token).sub;
    } catch {
      // Expirado e adulterado dão a mesma resposta: o app trata os dois
      // mandando o usuário para o login, e detalhar ajudaria só quem testa
      // token na mão.
      throw new UnauthorizedException('Sessão expirada. Faça login de novo.');
    }

    const usuario = await this.prisma.users.findUnique({
      where: { id: sub },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        released: true,
        permissions: { select: { permission: true } },
        user_integrations: {
          where: { type: { in: ['vendor', 'company'] } },
          select: { type: true, seller_code: true, erp_sync_id: true },
        },
      },
    });

    if (!usuario) {
      throw new UnauthorizedException('Conta não encontrada.');
    }

    if (!usuario.released) {
      throw new ForbiddenException('Conta bloqueada. Fale com o administrador.');
    }

    return {
      id: Number(usuario.id),
      nome: usuario.name,
      email: usuario.email,
      perfil: usuario.role as Perfil,
      codvend:
        usuario.user_integrations.find((i) => i.type === 'vendor')?.seller_code ??
        null,
      codparc:
        Number(
          usuario.user_integrations.find((i) => i.type === 'company')?.erp_sync_id,
        ) || null,
      permissoes: usuario.permissions.map((p) => p.permission as Permissao),
    };
  }
}
