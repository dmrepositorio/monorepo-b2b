import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  private readonly apiKeys: string[];

  constructor(private readonly reflector: Reflector) {
    const raw = process.env.API_KEY ?? '';
    this.apiKeys = raw
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const path = req.originalUrl ?? req.url ?? '';

    // Exceções para Swagger (para não travar a documentação).
    if (
      path.startsWith('/api/docs') ||
      path.startsWith('/api/docs-json') ||
      path.startsWith('/api/swagger')
    ) {
      return true;
    }

    const apiKey = req.header('X-API-KEY');

    if (this.apiKeys.length === 0 || !apiKey || !this.apiKeys.includes(apiKey)) {
      throw new UnauthorizedException('X-API-KEY não encontrado.');
    }

    return true;
  }
}

