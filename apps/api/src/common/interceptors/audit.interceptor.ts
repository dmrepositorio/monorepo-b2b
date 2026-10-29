import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { PrismaService } from '../../prisma/prisma.service';
import type { Sessao } from '../auth/session.decorator';

/**
 * Grava em `audit_log` cada operação (POST/PUT/PATCH/DELETE) de quem está
 * logado — no ERP tudo aparece como o usuário técnico, então é aqui que fica
 * quem fez.
 *
 * Grava no `finish` da resposta para pegar o status final, inclusive de erro
 * (o filtro de exceção responde depois do interceptor). Falha ao gravar o log
 * não derruba a operação: só vai para o log do servidor.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    // O SessionGuard roda antes e só preenche `usuario` em rota com sessão.
    const usuario = (req as any).usuario as Sessao | undefined;

    if (!usuario || req.method === 'GET' || req.method === 'HEAD') {
      return next.handle();
    }

    // Criar pedido não tem :nunota na rota; o número vem na resposta.
    let nunota = Number(req.params?.nunota) || null;

    res.once('finish', () => {
      this.prisma.audit_log
        .create({
          data: {
            user_id: BigInt(usuario.id),
            sid: usuario.sid,
            perfil: usuario.perfil,
            codvend: usuario.codvendSessao,
            codparc: usuario.codparc,
            metodo: req.method,
            rota: (req.originalUrl ?? req.url).slice(0, 255),
            status: res.statusCode,
            nunota,
          },
        })
        .catch((err) =>
          this.logger.error(
            `Não gravou auditoria de ${req.method} ${req.originalUrl}: ${err?.message ?? err}`,
          ),
        );
    });

    return next.handle().pipe(
      tap((resultado) => {
        nunota ??= Number((resultado as any)?.nunota) || null;
      }),
    );
  }
}
