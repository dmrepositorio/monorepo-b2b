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
import { GatewayError, SEM_PERMISSAO } from '../../modules/erp-gateway/gateway.client';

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
  pagamento_pendente?: unknown;
};

/**
 * Padrões de erro técnico de banco/ORM/SQL que nunca devem chegar ao cliente.
 * Quando vêm embrulhados num 400 (ex.: erro de query do ERP), viram 500.
 */
const PADROES_ERRO_BANCO = [
  /\bORA-/i,
  /\bPLS-\d{4,5}\b/i,
  /\bTNS-\d{4,5}\b/i,
  /\bSP2-\d{4}\b/i,
  /\boracle\b/i,
  /\bDbExplorerSP\b/i,
  /\bSQLException\b/i,
  /\bSQLSTATE\b/i,
  /\bjava\.sql\./i,
  /\bPrismaClient/i,
];

/**
 * Padrões de fingerprinting de tecnologia/integração (Oracle, Sankhya, Java).
 * Qualquer resposta que case aqui é trocada por mensagem genérica com
 * `show: false`, mantendo o detalhe original apenas no log do servidor.
 */
const PADROES_DETALHE_TECNICO = [
  ...PADROES_ERRO_BANCO,
  /\bsankhya\b/i,
  /\bbr\.com\.sankhya\b/i,
  /\bCRUDServiceProvider\b/i,
  /\bPesquisaCepSP\b/i,
  /\bMobileLoginSP\b/i,
  /\bActionButtonsSP\b/i,
  /\bCACSP\b/i,
  /\bjava\.(lang|net)\./i,
];

function casaPadroes(value: unknown, padroes: RegExp[]): boolean {
  if (typeof value === 'string') {
    return padroes.some((rx) => rx.test(value));
  }
  if (Array.isArray(value)) {
    return value.some((item) => casaPadroes(item, padroes));
  }
  if (value && typeof value === 'object') {
    return Object.values(value).some((item) => casaPadroes(item, padroes));
  }
  return false;
}

function contemErroBanco(value: unknown): boolean {
  return casaPadroes(value, PADROES_ERRO_BANCO);
}

function contemDetalheTecnico(value: unknown): boolean {
  return casaPadroes(value, PADROES_DETALHE_TECNICO);
}

/**
 * Falha da API Gateway do ERP que escapou do serviço: vira um status HTTP que
 * diz ao app o que aconteceu, com texto fixo. O detalhe do Gateway (código,
 * mensagem do Sankhya) fica só no log, pelo trace_id.
 */
function respostaGateway(e: GatewayError): { httpStatus: number; error: string } {
  if (e.codigo === 'NAO_CONFIGURADO') {
    return {
      httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
      error: 'A integração com o ERP não está configurada.',
    };
  }
  if (e.status === 0 || e.codigo === 'SEM_RESPOSTA') {
    return {
      httpStatus: HttpStatus.GATEWAY_TIMEOUT,
      error: 'O ERP demorou demais para responder. Tente de novo.',
    };
  }
  if (e.status === HttpStatus.TOO_MANY_REQUESTS) {
    return {
      httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
      error: 'O ERP está ocupado agora. Tente de novo em instantes.',
    };
  }
  if (e.codigo === 'LOAD_RECORDS' && SEM_PERMISSAO.test(e.detalhe ?? '')) {
    return {
      httpStatus: HttpStatus.BAD_GATEWAY,
      error: 'A integração não tem permissão para ler este dado no ERP. Avise o administrador.',
    };
  }
  return {
    httpStatus: HttpStatus.BAD_GATEWAY,
    error: 'O ERP recusou ou falhou: tente de novo',
  };
}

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
    const detalheTecnico = contemDetalheTecnico(error);
    const erroBanco = contemErroBanco(error);
    const sanitizado = !(exception instanceof HttpException) || detalheTecnico;

    let payload: ApiErrorResponse;
    // Erro de validação sai como 412, igual ao ResponseFactory::preconditionFailed.
    let httpStatus =
      isValidationLike && !detalheTecnico
        ? HttpStatus.PRECONDITION_FAILED
        : statusCode;

    if (exception instanceof GatewayError) {
      const g = respostaGateway(exception);
      httpStatus = g.httpStatus;
      payload = {
        status: 'exception',
        trace_id: traceId,
        show: true,
        error: g.error,
      };
    } else if (detalheTecnico) {
      if (statusCode === HttpStatus.UNAUTHORIZED) {
        payload = {
          status: 'unauthorized',
          trace_id: traceId,
          show: false,
          error: 'Não autorizado',
        };
      } else if (statusCode === HttpStatus.FORBIDDEN) {
        payload = {
          status: 'exception',
          trace_id: traceId,
          show: false,
          error: 'Acesso negado',
        };
      } else if (statusCode === HttpStatus.NOT_FOUND) {
        payload = {
          status: 'not_found',
          trace_id: traceId,
          show: false,
          error: 'Recurso não encontrado',
        };
      } else {
        if (statusCode === HttpStatus.BAD_REQUEST && erroBanco) {
          httpStatus = HttpStatus.INTERNAL_SERVER_ERROR;
        }
        payload = {
          status: 'exception',
          trace_id: traceId,
          show: false,
          error: 'Erro interno',
        };
      }
    } else if (statusCode === HttpStatus.UNAUTHORIZED) {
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
      const respObj =
        exception instanceof HttpException
          ? (exception.getResponse() as Record<string, unknown> | string)
          : null;
      const pagamentoPendente =
        statusCode === HttpStatus.CONFLICT &&
        respObj &&
        typeof respObj === 'object' &&
        'pagamento_pendente' in respObj
          ? respObj.pagamento_pendente
          : undefined;

      payload = {
        status: 'exception',
        trace_id: traceId,
        show: false,
        error: mensagemNossa ? error : 'Erro interno',
        ...(pagamentoPendente !== undefined
          ? { pagamento_pendente: pagamentoPendente }
          : {}),
      };
    }

    if (httpStatus >= 500 || sanitizado) {
      const rota =
        req.route?.path ??
        req.path ??
        (req.originalUrl ? req.originalUrl.split('?')[0] : '');
      const erroOriginal =
        typeof error === 'string' ? error : JSON.stringify(error);
      const stack =
        exception instanceof Error ? exception.stack : String(exception);
      const detalhe =
        stack && stack.includes(erroOriginal)
          ? stack
          : `${erroOriginal}${stack ? `\n${stack}` : ''}`;

      // `detalhe` carrega a mensagem original e o `.stack` associados ao mesmo
      // trace_id devolvido ao cliente, sem logar query string, headers ou body.
      this.logger.error(
        `${req.method} ${rota} -> ${httpStatus} trace=${traceId}`,
        detalhe,
      );

      if (httpStatus >= 500) {
        // Mesmo trace_id do app e do log: o erro reportado acha a linha do log.
        Sentry.captureException(exception, {
          tags: { trace_id: traceId, rota: `${req.method} ${rota}` },
        });
      }
    }

    res.status(httpStatus).json(payload);
  }
}

