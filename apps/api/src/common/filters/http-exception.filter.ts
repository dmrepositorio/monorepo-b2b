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
import * as Sentry from '@sentry/node';
import { THROTTLE_ERROR_MESSAGE } from '../throttle/client-ip-throttler.guard';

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

    // Quando lançamos BadRequestException com um mapa { campo: [msgs] }, o
    // Nest devolve o próprio objeto — sem `message` nem `error`. Ler só esses
    // dois campos descartava o mapa e mandava "Bad Request Exception" pro app.
    const isFieldMap =
      resp &&
      typeof resp === 'object' &&
      !Array.isArray(resp) &&
      message === undefined &&
      errorField === undefined &&
      Object.keys(resp).length > 0;

    const error = isFieldMap
      ? resp
      : (message ??
        errorField ??
        (typeof exception.message === 'string'
          ? exception.message
          : 'Erro desconhecido'));

    // A API antiga devolvia erro de validação como 412 precondition_failed.
    const isValidationLike =
      statusCode === HttpStatus.BAD_REQUEST &&
      (isFieldMap || Array.isArray(message) || (typeof message === 'object' && message !== null));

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
    // Erro de validação sai como 412, igual ao ResponseFactory::preconditionFailed.
    const httpStatus = isValidationLike
      ? HttpStatus.PRECONDITION_FAILED
      : statusCode;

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
    } else if (statusCode === HttpStatus.TOO_MANY_REQUESTS) {
      const mensagemClara =
        typeof error === 'string' &&
        error.trim().length > 0 &&
        error !== 'ThrottlerException: Too Many Requests';

      payload = {
        status: 'exception',
        trace_id: traceId,
        show: true,
        error: mensagemClara ? error : THROTTLE_ERROR_MESSAGE,
      };
    } else {
      // Só sai para o cliente a mensagem que nós mesmos escrevemos, via
      // HttpException. Erro que vem de fora (Prisma, TypeError) vira "Erro
      // interno": o dump do Prisma leva junto a query, o caminho do arquivo no
      // servidor e a mensagem crua do Postgres. O detalhe fica no log, achável
      // pelo mesmo trace_id que o app recebe.
      const mensagemNossa =
        exception instanceof HttpException && typeof error === 'string';

      payload = {
        status: 'exception',
        trace_id: traceId,
        show: false,
        error: mensagemNossa ? error : 'Erro interno',
      };
    }

    if (statusCode >= 500) {
      // `exception`, não `error`: este último já é só a mensagem extraída, e
      // string nunca tem `.stack` — o log ficava sem nenhum detalhe do erro.
      this.logger.error(
        `${req.method} ${req.originalUrl} -> ${statusCode} trace=${traceId}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
      // Mesmo trace_id do app e do log: o erro reportado acha a linha do log.
      Sentry.captureException(exception, {
        tags: { trace_id: traceId, rota: `${req.method} ${req.route?.path ?? req.path}` },
      });
    }

    res.status(httpStatus).json(payload);
  }
}

