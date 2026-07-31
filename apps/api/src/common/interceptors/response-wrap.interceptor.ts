import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import type { Request } from 'express';
import { map } from 'rxjs/operators';
import { Observable } from 'rxjs';

type ApiSuccessResponse<T = unknown> = {
  status: 'success';
  data: T;
};

@Injectable()
export class ResponseWrapInterceptor implements NestInterceptor {
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<ApiSuccessResponse> {
    const http = context.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();

    return next.handle().pipe(
      map((result) => {
        // Se algum controller usou @Res() e já respondeu, não vamos reformatar.
        if (res?.headersSent) return result as any;

        const path = req.originalUrl ?? req.url ?? '';
        // Evita “wrapper” nas rotas internas do Swagger.
        if (
          path.startsWith('/api/docs') ||
          path.startsWith('/api/docs-json') ||
          path.startsWith('/api/swagger')
        ) {
          return result as any;
        }

        // Evita “duplo wrap” se alguém já devolveu no formato do design system.
        if (
          result &&
          typeof result === 'object' &&
          (result as any).status === 'success' &&
          'data' in (result as any)
        ) {
          return result as ApiSuccessResponse;
        }

        const data =
          result === undefined || result === null ? [] : (result as any);

        return {
          status: 'success',
          data,
        };
      }),
    );
  }
}

