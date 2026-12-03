import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerLimitDetail,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { Sessao } from '../../common/auth/session.decorator';

export const ORDER_CREATE_THROTTLE_NAME = 'order_create';
export const DEFAULT_ORDER_CREATE_THROTTLE_LIMIT = 10;
export const DEFAULT_ORDER_CREATE_THROTTLE_TTL_MS = 60_000;

export function lerInteiroPositivoEnv(
  valor: string | undefined,
  padrao: number,
): number {
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return padrao;
  return Math.floor(n);
}

export function lerLimiteCriacaoPedido(): number {
  return lerInteiroPositivoEnv(
    process.env.ORDER_CREATE_THROTTLE_LIMIT,
    DEFAULT_ORDER_CREATE_THROTTLE_LIMIT,
  );
}

export function lerJanelaCriacaoPedidoMs(): number {
  return lerInteiroPositivoEnv(
    process.env.ORDER_CREATE_THROTTLE_TTL_MS,
    DEFAULT_ORDER_CREATE_THROTTLE_TTL_MS,
  );
}

/**
 * Limite de criação de pedidos por usuário autenticado e janela de tempo em
 * `POST /orders`.
 *
 * Aplicado como guard de rota (`@UseGuards`) para rodar depois do
 * `SessionGuard` (quando `req.usuario` já está carregado), sem interferir no
 * `ThrottlerGuard` global nem exigir alteração em `app.module.ts`.
 */
@Injectable()
export class OrderCreateThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
  ) {
    super(options, storageService, reflector);
    this.errorMessage =
      'Muitas tentativas de criação de pedido. Aguarde um momento antes de tentar novamente.';
  }

  override async onModuleInit(): Promise<void> {
    await super.onModuleInit();
    this.throttlers = [
      {
        name: ORDER_CREATE_THROTTLE_NAME,
        limit: () => lerLimiteCriacaoPedido(),
        ttl: () => lerJanelaCriacaoPedidoMs(),
      },
    ];
    this.commonOptions = {
      ...this.commonOptions,
      getTracker: this.getTracker.bind(this),
      generateKey: this.generateKey.bind(this),
    };
  }

  protected override async getTracker(
    req: Record<string, any>,
  ): Promise<string> {
    const usuario = req.usuario as Sessao | undefined;
    if (usuario?.id != null) {
      return `user:${usuario.id}`;
    }
    return req.ip ?? 'unknown';
  }

  protected override async getErrorMessage(): Promise<string> {
    return this.errorMessage;
  }

  protected override async throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const { res } = this.getRequestResponse(context);
    if (typeof res?.header === 'function') {
      res.header('Retry-After', String(throttlerLimitDetail.timeToBlockExpire));
    }
    return super.throwThrottlingException(context, throttlerLimitDetail);
  }
}
