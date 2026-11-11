import * as Sentry from '@sentry/node';

/**
 * Sentry da API. Precisa ser o primeiro import do `main.ts`: ele instrumenta
 * http/express ao carregar. Sem `SENTRY_DSN` não liga — dev local não manda nada.
 */
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    // Só erros: trace de toda requisição sai caro e ninguém pediu.
    tracesSampleRate: 0,
    // O padrão manda corpo e cabeçalhos: senha do login, token e X-API-KEY.
    dataCollection: { httpBodies: [], httpHeaders: false, cookies: false },
  });
}
