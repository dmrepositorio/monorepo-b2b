import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'crypto';

type ApiErrorResponse = {
  status:
    | 'bad_request'
    | 'precondition_failed'
    | 'unauthorized'
    | 'not_found'
    | 'exception';
  trace_id: string;
  show: boolean;
  error: unknown;
};

function extractError(exception: unknown): {
  statusCode: number;
  error: unknown;
  isValidationLike: boolean;
} {
  if (exception instanceof HttpException) {
    const statusCode = exception.getStatus();
    const resp = exception.getResponse() as any;

    // Nest often returns: { message: string[] | string, error: string, statusCode: number }
    const message = resp?.message;
    const errorField = resp?.error;

    const error =
      message ?? errorField ?? (typeof exception.message === 'string' ? exception.message : 'Erro desconhecido');

    const isValidationLike =
      statusCode === HttpStatus.BAD_REQUEST &&
      (Array.isArray(message) ||
        typeof message === 'string' ||
        (typeof message === 'object' && message !== null));

    return { statusCode, error, isValidationLike };
  }

  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    error:
      exception && typeof exception === 'object' && 'message' in exception
        ? (exception as any).message
        : 'Erro desconhecido',
    isValidationLike: false,
  };
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();

    const traceId = randomUUID();
    const { statusCode, error, isValidationLike } = extractError(exception);

    let payload: ApiErrorResponse;

    if (statusCode === HttpStatus.UNAUTHORIZED) {
      payload = {
        status: 'unauthorized',
        trace_id: traceId,
        show: false,
        error: typeof error === 'string' ? error : 'Não autorizado',
      };
    } else if (statusCode === HttpStatus.BAD_REQUEST) {
      payload = {
        status: isValidationLike ? 'precondition_failed' : 'bad_request',
        trace_id: traceId,
        show: isValidationLike ? false : true,
        error,
      };
    } else if (statusCode === HttpStatus.NOT_FOUND) {
      payload = {
        status: 'not_found',
        trace_id: traceId,
        show: true,
        error: typeof error === 'string' ? error : 'Recurso não encontrado',
      };
    } else {
      payload = {
        status: 'exception',
        trace_id: traceId,
        show: false,
        error: typeof error === 'string' ? error : 'Erro interno',
      };
    }

    if (statusCode >= 500) {
      this.logger.error(
        `${req.method} ${req.originalUrl} -> ${statusCode} trace=${traceId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }

    res.status(statusCode).json(payload);
  }
}

