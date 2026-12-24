import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { TokenService } from './token.service';
import {
  AUTENTICADO_KEY,
  IGNORA_SESSAO_KEY,
  SOMENTE_ADMIN_KEY,
  OrigemPedido,
  PERMISSOES_KEY,
  PERMISSOES_QUALQUER_KEY,
  Sessao,
} from './session.decorator';
import type { Perfil, Permissao } from '../../modules/admin/permissions.catalog';
import { LicencaService, MENSAGEM_RECURSO } from '../licenca/licenca.service';
import { RECURSOS_KEY } from '../licenca/recurso.decorator';
import {
  RECURSOS,
  recursoDaPermissao,
  recursosDoPerfil,
  type Recurso,
} from '../licenca/recursos.catalog';

type UsuarioBancoSessao = {
  id: bigint | number;
  name: string;
  email: string;
  documento?: string | null;
  role: string;
  permissions: { permission: string }[];
  user_integrations: {
    type: string;
    seller_code: number | null;
    erp_sync_id: string | null;
    meta?: unknown;
  }[];
};

/**
 * Deriva papel, `codvend`, `codparc`, `codemp`, `origemPedido` e permissão de
 * ajuste de preço exclusivamente dos dados persistidos no servidor (`users`,
 * `user_integrations` e `user_sessions`).
 *
 * Conta `empresa` nunca herda vínculo de vendedor (mesmo que exista linha
 * residual em `user_integrations`), e conta `vendedor` nunca fica presa a
 * `codparc` de empresa. Perfis desconhecidos falham fechado.
 */
export function derivarSessao(params: {
  sid: string;
  codvendSessao: number | null;
  codempSessao?: number | null;
  usuario: UsuarioBancoSessao;
}): Sessao {
  const { sid, codvendSessao, codempSessao, usuario } = params;
  const perfil = usuario.role as Perfil;

  const vendor = usuario.user_integrations.find((i) => i.type === 'vendor');
  const codvendVinculo = vendor?.seller_code ?? null;
  const codparcVinculo =
    Number(
      usuario.user_integrations.find((i) => i.type === 'company')?.erp_sync_id,
    ) || null;

  const ehEmpresa = perfil === 'empresa';
  const ehVendedor =
    (perfil === 'vendedor' && codvendSessao != null) ||
    ((perfil === 'admin' || perfil === 'supervisor') &&
      codvendVinculo != null &&
      codvendSessao != null);

  const codvend = ehEmpresa ? null : codvendVinculo;
  const codparc = ehEmpresa ? codparcVinculo : null;
  const codempMeta = ehEmpresa
    ? null
    : codempPositivo((vendor?.meta as Record<string, unknown> | null)?.codemp);
  const codemp = codempPositivo(codempSessao) ?? codempMeta;
  const origemPedido: OrigemPedido | null = ehEmpresa
    ? 'empresa'
    : ehVendedor
      ? 'vendedor'
      : null;

  return {
    id: Number(usuario.id),
    sid,
    codvendSessao,
    nome: usuario.name,
    email: usuario.email,
    perfil,
    codvend,
    codparc,
    codemp,
    origemPedido,
    podeAjustarPreco: ehVendedor,
    documento: usuario.documento ?? null,
    permissoes: usuario.permissions.map((p) => p.permission as Permissao),
  };
}

/**
 * Sessão e permissão.
 *
 * Só exige login onde a rota pediu: sem `@RequirePermission` nem
 * `@Autenticado` ela passa sem token, protegida apenas pela API key como
 * sempre foi. Se vier token, porém, ele precisa estar vivo (ver
 * `user_sessions`) — e cada requisição com token válido renova a inatividade.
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
    @Optional() private readonly licenca?: LicencaService,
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

    const somenteAdmin =
      this.reflector.getAllAndOverride<boolean>(SOMENTE_ADMIN_KEY, alvos) ?? false;

    // Recurso da rota vale antes de tudo, inclusive no login e na rota
    // pública: é a instância que não tem aquilo, não quem está chamando.
    const recursosRota =
      this.reflector.getAllAndOverride<Recurso[]>(RECURSOS_KEY, alvos) ?? [];
    const desligados = this.licenca ? await this.licenca.desligados() : new Set<Recurso>();
    if (recursosRota.some((r) => desligados.has(r))) {
      throw new ForbiddenException(MENSAGEM_RECURSO);
    }

    if (this.reflector.getAllAndOverride<boolean>(IGNORA_SESSAO_KEY, alvos)) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const token = this.lerToken(req);

    if (!exigidas.length && !qualquer.length && !exigeSessao && !somenteAdmin) {
      // Rota pública com token: renova a sessão, e token morto dá 401 — senão
      // quem só navega no catálogo nunca descobriria que a sessão caiu.
      if (token) await this.validarToken(token);
      return true;
    }

    const sessao = await this.carregarSessao(token);

    // Conta de perfil sem recurso (vendedor ou empresa) não usa a sessão.
    if (recursosDoPerfil(sessao.perfil).some((r) => desligados.has(r))) {
      throw new ForbiddenException(MENSAGEM_RECURSO);
    }
    // Permissão de recurso desligado some da sessão, e a rota que exige
    // só ela responde 403 até para o admin.
    const doRecursoDesligado = (p: Permissao) => {
      const r = recursoDaPermissao(p);
      return r !== null && desligados.has(r);
    };
    sessao.permissoes = sessao.permissoes.filter((p) => !doRecursoDesligado(p));
    // Admin ou supervisor com vínculo de vendedor continua no painel, mas não
    // vende como vendedor sem o recurso: perde a origem do pedido e o ajuste
    // de preço.
    if (desligados.has(RECURSOS.ACESSO_VENDEDOR) && sessao.origemPedido === 'vendedor') {
      sessao.origemPedido = null;
      sessao.podeAjustarPreco = false;
    }
    if (
      exigidas.some(doRecursoDesligado) ||
      (qualquer.length && qualquer.every(doRecursoDesligado))
    ) {
      throw new ForbiddenException(MENSAGEM_RECURSO);
    }

    (req as any).usuario = sessao;

    // O admin não depende de linha em user_permissions: é o papel que libera.
    // Sem isso, desmarcar a permissão errada trancaria todo mundo para fora.
    if (sessao.perfil === 'admin') return true;
    if (somenteAdmin) {
      throw new ForbiddenException('Só o administrador do fornecedor tem acesso a esta parte.');
    }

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

  private lerToken(req: Request): string {
    const cabecalho = req.header('Authorization') ?? '';
    return cabecalho.startsWith('Bearer ') ? cabecalho.slice(7).trim() : '';
  }

  /** Confere a sessão no banco e renova a inatividade. */
  private async validarToken(token: string) {
    // Desconhecido, encerrado no logout ou vencido por inatividade dão a
    // mesma resposta: o app trata todos mandando o usuário para o login, e
    // detalhar ajudaria só quem testa token na mão.
    const sessao = await this.tokens.renovar(token);
    if (!sessao) {
      throw new UnauthorizedException('Sessão expirada. Faça login de novo.');
    }
    return sessao;
  }

  private async carregarSessao(token: string): Promise<Sessao> {
    if (!token) {
      throw new UnauthorizedException('Faça login para continuar.');
    }

    const {
      sid,
      userId,
      codvend: codvendSessao,
      codemp: codempSessao,
    } = await this.validarToken(token);

    const usuario = await this.prisma.users.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        documento: true,
        role: true,
        released: true,
        permissions: { select: { permission: true } },
        user_integrations: {
          where: { type: { in: ['vendor', 'company'] } },
          select: { type: true, seller_code: true, erp_sync_id: true, meta: true },
        },
      },
    });

    if (!usuario) {
      throw new UnauthorizedException('Conta não encontrada.');
    }

    if (!usuario.released) {
      throw new ForbiddenException('Conta bloqueada. Fale com o administrador.');
    }

    return derivarSessao({ sid, codvendSessao, codempSessao, usuario });
  }
}

function codempPositivo(valor: unknown): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}
