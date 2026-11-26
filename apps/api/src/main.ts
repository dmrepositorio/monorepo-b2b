// Primeiro import de todos: o Sentry instrumenta o que for carregado depois.
import './instrument';
import { BadRequestException, Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { ResponseWrapInterceptor } from './common/interceptors/response-wrap.interceptor';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

// Os ids do Postgres são bigint e o JSON.stringify não sabe serializá-los.
// Sem isso, qualquer resposta que carregue um id estoura em runtime.
(BigInt.prototype as any).toJSON = function () {
  return Number(this);
};

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  // O padrão de 100 KB não cabe o pedido de orçamento colado no agente, que
  // aceita até 2.000 linhas.
  app.useBodyParser('json', { limit: '1mb' });
  const logger = new Logger('Bootstrap');

  app.setGlobalPrefix('api');

  // CORS_ORIGINS = lista separada por vírgula (loja e painel). Sem a variável
  // mantém o comportamento antigo (qualquer origem) para não quebrar o deploy;
  // em produção ela deve estar definida (pentest 26/11: origem refletida com
  // credentials).
  const corsOrigins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.enableCors({
    origin: corsOrigins.length ? corsOrigins : true,
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (validationErrors) => {
        // Compat com o Flutter: erro deve ser um objeto { campo: [mensagens] }.
        // Assim o app consegue dar join com quebras de linha.
        const formatted: Record<string, string[]> = {};

        for (const err of validationErrors) {
          const constraints = err.constraints ? Object.values(err.constraints) : [];
          if (constraints.length > 0) {
            formatted[err.property] = constraints;
          } else if (!(err.property in formatted)) {
            formatted[err.property] = ['Parâmetro inválido.'];
          }
        }

        return new BadRequestException(formatted);
      },
    }),
  );

  app.useGlobalInterceptors(new ResponseWrapInterceptor());
  app.useGlobalFilters(new HttpExceptionFilter());

  if (process.env.NODE_ENV !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Força de Vendas - API B2B (padrão NestJS)')
      .setDescription('API padrão para o app Flutter (wrapper/status/trace_id).')
      .setVersion('1.0')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
    logger.log('Swagger: /api/docs');
  }

  const port = Number(process.env.PORT ?? process.env.FV_API_PORT ?? 8000);
  const host = process.env.HOST ?? '0.0.0.0';

  await app.listen(port, host);
  logger.log(`API B2B rodando em http://${host}:${port}/api`);
}

bootstrap().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Failed to bootstrap application:', err);
  process.exit(1);
});

