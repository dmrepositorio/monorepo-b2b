import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import helmet, { type HelmetOptions } from 'helmet';

export const HSTS_MAX_AGE_SECONDS = 31_536_000;

export const API_PERMISSIONS_POLICY =
  'camera=(), microphone=(), geolocation=(), payment=(), usb=()';

const SWAGGER_PATH_RE = /^\/(?:api\/)?docs(?:\/|-json|-yaml|$)/;

const BASE_HELMET_OPTIONS = {
  strictTransportSecurity: {
    maxAge: HSTS_MAX_AGE_SECONDS,
    includeSubDomains: true,
    preload: false,
  },
  xContentTypeOptions: true,
  xFrameOptions: { action: 'deny' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  // Banners (/api/banners/:id/imagem) e arquivos de marca (/api/settings/:slug)
  // são embutidos por <img>/<link> a partir da loja e do painel em outra origem.
  crossOriginResourcePolicy: { policy: 'cross-origin' },
} satisfies HelmetOptions;

const apiHelmet = helmet({
  ...BASE_HELMET_OPTIONS,
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'none'"],
    },
  },
});

const swaggerHelmet = helmet({
  ...BASE_HELMET_OPTIONS,
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https://validator.swagger.io'],
      fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
    },
  },
});

export function isSwaggerPath(path: string): boolean {
  return SWAGGER_PATH_RE.test(path);
}

/**
 * Aplica os cabeçalhos HTTP de segurança na API via Helmet e Permissions-Policy.
 *
 * Em rotas do Swagger (`/docs`, ativo fora de produção), aplica CSP compatível
 * com o Swagger UI sem duplicar cabeçalhos.
 */
export function applySecurityHeaders(
  app: NestExpressApplication,
  options: { enableSwaggerCsp?: boolean } = {},
): void {
  const enableSwaggerCsp =
    options.enableSwaggerCsp ?? process.env.NODE_ENV !== 'production';

  app.disable('x-powered-by');

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Permissions-Policy', API_PERMISSIONS_POLICY);
    if (enableSwaggerCsp && isSwaggerPath(req.path)) {
      swaggerHelmet(req, res, next);
      return;
    }
    apiHelmet(req, res, next);
  });
}
