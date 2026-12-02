import 'reflect-metadata';
import { Controller, Get } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  API_PERMISSIONS_POLICY,
  applySecurityHeaders,
  isSwaggerPath,
} from './security-headers';

@Controller('ping')
class PingController {
  @Get()
  ping() {
    return { ok: true };
  }
}

function getRawHeaders(res: request.Response): string[] {
  const raw = (res as unknown as { res?: { rawHeaders?: string[] } }).res
    ?.rawHeaders;
  expect(Array.isArray(raw) && raw.length > 0).toBe(true);
  return raw ?? [];
}

function countHeaderOccurrences(res: request.Response, target: string): number {
  const rawHeaders = getRawHeaders(res);
  const lower = target.toLowerCase();
  let count = 0;
  for (let i = 0; i < rawHeaders.length; i += 2) {
    if (rawHeaders[i].toLowerCase() === lower) {
      count += 1;
    }
  }
  return count;
}

const MONITORED_HEADERS = [
  'strict-transport-security',
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
  'permissions-policy',
  'content-security-policy',
  'cross-origin-resource-policy',
];

async function createApp(enableSwagger: boolean): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    controllers: [PingController],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  applySecurityHeaders(app, { enableSwaggerCsp: enableSwagger });
  app.setGlobalPrefix('api');

  if (enableSwagger) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('API B2B Test')
      .setVersion('1.0')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }

  await app.init();
  return app;
}

describe('Security headers (Helmet + Permissions-Policy)', () => {
  describe('isSwaggerPath', () => {
    it.each([
      '/docs',
      '/docs/',
      '/docs/swagger-ui.css',
      '/docs/swagger-ui-init.js',
      '/docs-json',
      '/docs-yaml',
      '/api/docs',
      '/api/docs/',
      '/api/docs-json',
    ])('reconhece rota do Swagger: %s', (path) => {
      expect(isSwaggerPath(path)).toBe(true);
    });

    it.each([
      '/api/health',
      '/api/companies',
      '/api/documents',
      '/docs-outro',
      '/api/docs-outro',
    ])('não relaxa CSP para rota comum: %s', (path) => {
      expect(isSwaggerPath(path)).toBe(false);
    });
  });

  describe('com Swagger habilitado (fora de produção)', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createApp(true);
    });

    afterAll(async () => {
      await app.close();
    });

    it('envia todos os cabeçalhos de segurança na API, remove x-powered-by e não duplica', async () => {
      const res = await request(app.getHttpServer()).get('/api/ping').expect(200);

      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['strict-transport-security']).toBe(
        'max-age=31536000; includeSubDomains',
      );
      expect(res.headers['strict-transport-security']).not.toContain('preload');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(res.headers['permissions-policy']).toBe(API_PERMISSIONS_POLICY);
      expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');

      const csp = res.headers['content-security-policy'];
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("base-uri 'none'");
      expect(csp).toContain("form-action 'none'");
      expect(csp).not.toContain("'unsafe-inline'");

      for (const header of MONITORED_HEADERS) {
        expect(countHeaderOccurrences(res, header)).toBe(1);
      }
    });

    it('mantém os cabeçalhos de segurança também em respostas 404', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/rota-inexistente')
        .expect(404);

      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['strict-transport-security']).toBe(
        'max-age=31536000; includeSubDomains',
      );
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(res.headers['permissions-policy']).toBe(API_PERMISSIONS_POLICY);
    });

    it('serve o Swagger em /docs com CSP compatível com Swagger UI e sem duplicar cabeçalhos', async () => {
      const htmlRes = await request(app.getHttpServer()).get('/docs/').expect(200);

      expect(htmlRes.text).toContain('swagger-ui');
      expect(htmlRes.headers['x-powered-by']).toBeUndefined();
      expect(htmlRes.headers['strict-transport-security']).toBe(
        'max-age=31536000; includeSubDomains',
      );
      expect(htmlRes.headers['strict-transport-security']).not.toContain('preload');
      expect(htmlRes.headers['x-content-type-options']).toBe('nosniff');
      expect(htmlRes.headers['x-frame-options']).toBe('DENY');
      expect(htmlRes.headers['referrer-policy']).toBe(
        'strict-origin-when-cross-origin',
      );
      expect(htmlRes.headers['permissions-policy']).toBe(API_PERMISSIONS_POLICY);

      const csp = htmlRes.headers['content-security-policy'];
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("script-src 'self' 'unsafe-inline'");
      expect(csp).toContain("style-src 'self' 'unsafe-inline'");
      expect(csp).toContain("img-src 'self' data: https://validator.swagger.io");
      expect(csp).toContain("frame-ancestors 'none'");

      for (const header of MONITORED_HEADERS) {
        expect(countHeaderOccurrences(htmlRes, header)).toBe(1);
      }

      const jsonRes = await request(app.getHttpServer()).get('/docs-json').expect(200);
      expect(jsonRes.body.openapi).toBeDefined();
      expect(jsonRes.headers['x-powered-by']).toBeUndefined();
      for (const header of MONITORED_HEADERS) {
        expect(countHeaderOccurrences(jsonRes, header)).toBe(1);
      }
    });
  });

  describe('em modo produção (Swagger desabilitado)', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createApp(false);
    });

    afterAll(async () => {
      await app.close();
    });

    it('mantém CSP restritiva mesmo em /docs quando Swagger está desligado', async () => {
      const res = await request(app.getHttpServer()).get('/docs').expect(404);

      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['content-security-policy']).toContain("default-src 'none'");
      expect(res.headers['content-security-policy']).not.toContain("'unsafe-inline'");
    });
  });
});
