import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
  NestMiddleware,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { PrismaService } from '../../prisma/prisma.service';
import type { Sessao } from '../auth/session.decorator';

/**
 * Grava em `audit_log`, com o usuário real:
 *  - cada operação (POST/PUT/PATCH/DELETE) de quem está logado — no ERP tudo
 *    aparece como o usuário técnico, então é aqui que fica quem fez;
 *  - toda tentativa negada (403), inclusive consulta, com o IP de origem.
 *
 * É middleware, e não interceptor, porque o 403 de permissão sai do guard,
 * antes de qualquer interceptor rodar. Grava no `finish` da resposta, quando
 * o guard já identificou o usuário e o status final é conhecido. Falha ao
 * gravar não derruba a operação: só vai para o log do servidor.
 */
@Injectable()
export class AuditMiddleware implements NestMiddleware {
  private readonly logger = new Logger('Auditoria');

  constructor(private readonly prisma: PrismaService) {}

  use(req: Request, res: Response, next: NextFunction) {
    res.once('finish', () => {
      // O SessionGuard só preenche `usuario` em rota com sessão.
      const usuario = (req as any).usuario as Sessao | undefined;
      const consulta = req.method === 'GET' || req.method === 'HEAD';
      if (!usuario || (consulta && res.statusCode !== 403)) return;

      this.prisma.audit_log
        .create({
          data: {
            user_id: BigInt(usuario.id),
            sid: usuario.sid,
            perfil: usuario.perfil,
            codvend: usuario.codvendSessao,
            codparc: usuario.codparc,
            metodo: req.method,
            rota: req.originalUrl.slice(0, 255),
            status: res.statusCode,
            nunota: (req as any).auditoriaNunota ?? null,
            ip: ipDe(req),
          },
        })
        .catch((err) =>
          this.logger.error(
            `Não gravou auditoria de ${req.method} ${req.originalUrl}: ${err?.message ?? err}`,
          ),
        );
    });
    next();
  }
}

/**
 * Anota o NUNOTA da operação para o middleware: vem da rota (`:nunota`) ou,
 * na criação do pedido, da resposta.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    (req as any).auditoriaNunota = Number(req.params?.nunota) || null;

    return next.handle().pipe(
      tap((resultado) => {
        (req as any).auditoriaNunota ??= Number((resultado as any)?.nunota) || null;
      }),
    );
  }
}

/** Atrás do proxy do Dokploy o IP real vem no X-Forwarded-For. */
function ipDe(req: Request): string | null {
  const encaminhado = req.header('x-forwarded-for')?.split(',')[0]?.trim();
  return (encaminhado || req.socket?.remoteAddress || '').slice(0, 64) || null;
}
