import { Prisma } from '@prisma/client';
import 'reflect-metadata';
import {
  ArgumentsHost,
  BadRequestException,
  ForbiddenException,
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
  INestApplication,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as Sentry from '@sentry/node';
import { HttpExceptionFilter } from './http-exception.filter';
import { GatewayError } from '../../modules/erp-gateway/gateway.client';

jest.mock('@sentry/node', () => ({
  captureException: jest.fn(),
}));
import { ResponseWrapInterceptor } from '../interceptors/response-wrap.interceptor';
import { CustomerController } from '../../modules/customer/customer.controller';
import { CustomerService } from '../../modules/customer/customer.service';
import { PublicCatalogController } from '../../modules/public-catalog/public-catalog.controller';
import { PublicCatalogService } from '../../modules/public-catalog/public-catalog.service';
import { ProductService } from '../../modules/product/product.service';
import { ProductImageService } from '../../modules/product-image/product-image.service';
import { BuscaProdutosService } from '../../modules/catalogo-erp/busca-produtos.service';
import { CatalogoConfigService } from '../../modules/catalogo-erp/catalogo-config.service';
import { CatalogoErpService } from '../../modules/catalogo-erp/catalogo-erp.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  _reiniciarGatewayParaTeste,
  definirGateway,
} from '../../modules/erp-gateway/gateway-config.store';
import { UserPayloadBuilder } from '../../modules/auth/user-payload.builder';
import { AcessoService } from '../auth/acesso.service';
import { TokenService } from '../auth/token.service';
import { ClientesErpService } from '../../modules/erp-gateway/clientes-erp.service';
import { ClientesEntregaService } from '../../modules/erp-gateway/clientes-entrega.service';
import { ClientesGravacaoService } from '../../modules/erp-gateway/clientes-gravacao.service';

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function criarHost(reqParcial?: Partial<Record<string, any>>) {
  const status = jest.fn();
  const json = jest.fn();
  status.mockReturnValue({ json });

  const req = {
    method: 'GET',
    path: '/api/public/products',
    originalUrl: '/api/public/products?search=x--&cpf=12345678901',
    route: { path: '/api/public/products' },
    ...reqParcial,
  };

  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => req,
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json };
}

describe('HttpExceptionFilter (B2B-18)', () => {
  let filter: HttpExceptionFilter;
  let errorSpy: jest.SpyInstance;
  const sentrySpy = Sentry.captureException as jest.Mock;

  beforeEach(() => {
    filter = new HttpExceptionFilter();
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    sentrySpy.mockClear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sanitiza BadRequestException com ORA-01756, devolve 500 + show:false + trace_id e loga o original sem query string', () => {
    const { host, status, json } = criarHost();
    const original = 'ORA-01756: string entre aspas nao finalizada adequadamente';

    filter.catch(new BadRequestException(original), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = json.mock.calls[0][0];
    expect(body).toEqual({
      status: 'exception',
      trace_id: expect.stringMatching(UUID_V4),
      show: false,
      error: 'Erro interno',
    });
    expect(JSON.stringify(body)).not.toMatch(/ORA-|Oracle|Sankhya/i);

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const [cabecalho, detalhe] = errorSpy.mock.calls[0];
    expect(cabecalho).toContain(`trace=${body.trace_id}`);
    expect(cabecalho).not.toContain('12345678901');
    expect(detalhe).toContain(original);
    expect(sentrySpy).toHaveBeenCalledTimes(1);
  });

  it('sanitiza exceção contendo "Oracle" sem vazar no corpo da resposta', () => {
    const { host, status, json } = criarHost();

    filter.catch(
      new InternalServerErrorException('Oracle listener recusou conexão'),
      host,
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = json.mock.calls[0][0];
    expect(body).toEqual({
      status: 'exception',
      trace_id: expect.stringMatching(UUID_V4),
      show: false,
      error: 'Erro interno',
    });
    expect(JSON.stringify(body)).not.toMatch(/Oracle/i);

    const [cabecalho, detalhe] = errorSpy.mock.calls[0];
    expect(cabecalho).toContain(`trace=${body.trace_id}`);
    expect(detalhe).toContain('Oracle listener recusou conexão');
  });

  it('sanitiza exceções contendo "Sankhya" (404 mantém 404, 500 mantém 500, show:false e log com trace_id)', () => {
    const h404 = criarHost({
      path: '/api/customers/cep/00000000',
      route: { path: '/api/customers/cep/:cep' },
    });
    const msgCep = 'CEP não localizado na base. Cadastre o endereço pelo Sankhya.';

    filter.catch(new NotFoundException(msgCep), h404.host);

    expect(h404.status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    const body404 = h404.json.mock.calls[0][0];
    expect(body404).toEqual({
      status: 'not_found',
      trace_id: expect.stringMatching(UUID_V4),
      show: false,
      error: 'Recurso não encontrado',
    });
    expect(JSON.stringify(body404)).not.toMatch(/Sankhya/i);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0][0]).toContain(`trace=${body404.trace_id}`);
    expect(errorSpy.mock.calls[0][1]).toContain(msgCep);
    expect(sentrySpy).not.toHaveBeenCalled();

    errorSpy.mockClear();

    const h500 = criarHost();
    filter.catch(
      new InternalServerErrorException('Não foi possível autenticar no Sankhya'),
      h500.host,
    );

    expect(h500.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body500 = h500.json.mock.calls[0][0];
    expect(body500).toEqual({
      status: 'exception',
      trace_id: expect.stringMatching(UUID_V4),
      show: false,
      error: 'Erro interno',
    });
    expect(JSON.stringify(body500)).not.toMatch(/Sankhya/i);
    expect(errorSpy.mock.calls[0][0]).toContain(`trace=${body500.trace_id}`);
    expect(errorSpy.mock.calls[0][1]).toContain('Não foi possível autenticar no Sankhya');
  });

  it('sanitiza mapa de campos se contiver detalhe técnico (ORA-/Sankhya)', () => {
    const { host, status, json } = criarHost();

    filter.catch(
      new BadRequestException({ search: ['ORA-00904: identificador inválido'] }),
      host,
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = json.mock.calls[0][0];
    expect(body.show).toBe(false);
    expect(body.error).toBe('Erro interno');
    expect(JSON.stringify(body)).not.toMatch(/ORA-/i);
    expect(errorSpy.mock.calls[0][0]).toContain(`trace=${body.trace_id}`);
    expect(errorSpy.mock.calls[0][1]).toContain('ORA-00904');
  });

  it('sanitiza erro não tratado (banco/Prisma/Error genérico) com 500, show:false e loga com trace_id', () => {
    const { host, status, json } = criarHost();
    const erro = new Error('PrismaClientKnownRequestError: relation "users" does not exist');

    filter.catch(erro, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = json.mock.calls[0][0];
    expect(body).toEqual({
      status: 'exception',
      trace_id: expect.stringMatching(UUID_V4),
      show: false,
      error: 'Erro interno',
    });
    expect(JSON.stringify(body)).not.toMatch(/Prisma|users/i);
    expect(errorSpy.mock.calls[0][0]).toContain(`trace=${body.trace_id}`);
    expect(errorSpy.mock.calls[0][1]).toContain('PrismaClientKnownRequestError');
  });

  it('preserva HttpException de negócio limpa (400, 401, 403, 404, 412, 503, 504)', () => {
    const casos: Array<{
      exc: HttpException;
      httpStatus: number;
      expected: Record<string, unknown>;
    }> = [
      {
        exc: new NotFoundException('CEP não encontrado'),
        httpStatus: 404,
        expected: { status: 'not_found', show: true, error: 'CEP não encontrado' },
      },
      {
        exc: new BadRequestException('CEP deve ter 8 dígitos'),
        httpStatus: 400,
        expected: { status: 'bad_request', show: true, error: 'CEP deve ter 8 dígitos' },
      },
      {
        exc: new BadRequestException({ document: ['CNPJ inválido'] }),
        httpStatus: 412,
        expected: {
          status: 'precondition_failed',
          show: false,
          error: { document: ['CNPJ inválido'] },
        },
      },
      {
        exc: new UnauthorizedException('Faça login para continuar.'),
        httpStatus: 401,
        expected: {
          status: 'unauthorized',
          show: false,
          error: 'Faça login para continuar.',
        },
      },
      {
        exc: new ForbiddenException('Este cliente não é a sua conta.'),
        httpStatus: 403,
        expected: {
          status: 'exception',
          show: false,
          error: 'Este cliente não é a sua conta.',
        },
      },
      {
        exc: new ServiceUnavailableException(
          'ERP temporariamente indisponível. Tente novamente em instantes.',
        ),
        httpStatus: 503,
        expected: {
          status: 'exception',
          show: false,
          error: 'ERP temporariamente indisponível. Tente novamente em instantes.',
        },
      },
      {
        exc: new GatewayTimeoutException(
          'O ERP demorou demais para responder. Tente novamente em instantes.',
        ),
        httpStatus: 504,
        expected: {
          status: 'exception',
          show: false,
          error: 'O ERP demorou demais para responder. Tente novamente em instantes.',
        },
      },
    ];

    for (const caso of casos) {
      const { host, status, json } = criarHost();
      filter.catch(caso.exc, host);
      expect(status).toHaveBeenCalledWith(caso.httpStatus);
      expect(json.mock.calls[0][0]).toEqual({
        ...caso.expected,
        trace_id: expect.stringMatching(UUID_V4),
      });
    }
  });

  it('preserva 429 com mensagem de negócio limpa e sem ORA-/Sankhya (sem depender de show)', () => {
    const { host, status, json } = criarHost();

    filter.catch(
      new HttpException('Muitas tentativas', HttpStatus.TOO_MANY_REQUESTS),
      host,
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.TOO_MANY_REQUESTS);
    const body = json.mock.calls[0][0];
    expect(body).toEqual(
      expect.objectContaining({
        status: 'exception',
        trace_id: expect.stringMatching(UUID_V4),
        error: 'Muitas tentativas',
      }),
    );
    expect(JSON.stringify(body)).not.toMatch(/ORA-|Oracle|Sankhya/i);
  });

  it('ORA-20xxx cru continua sendo sanitizado para 500 "Erro interno" com show:false', () => {
    const { host, status, json } = criarHost();

    filter.catch(new BadRequestException('ORA-20101: Vendedor inativo'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = json.mock.calls[0][0];
    expect(body).toEqual({
      status: 'exception',
      trace_id: expect.stringMatching(UUID_V4),
      show: false,
      error: 'Erro interno',
    });
    expect(JSON.stringify(body)).not.toMatch(/ORA-|Oracle|Sankhya/i);
  });
});

describe('HttpExceptionFilter: GatewayError (falha da API Gateway do ERP)', () => {
  let filter: HttpExceptionFilter;
  let errorSpy: jest.SpyInstance;
  const sentrySpy = Sentry.captureException as jest.Mock;

  beforeEach(() => {
    filter = new HttpExceptionFilter();
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    sentrySpy.mockClear();
  });
  afterEach(() => jest.restoreAllMocks());

  // Detalhe técnico típico do Sankhya: nunca pode chegar ao app.
  const DETALHE = 'ORA-00942: tabela ou view não existe em br.com.sankhya.CRUDServiceProvider';

  it.each([
    [
      'sem resposta (status 0)',
      new GatewayError(0, 'SEM_RESPOSTA', null, `Gateway não respondeu: timeout ${DETALHE}`),
      HttpStatus.GATEWAY_TIMEOUT,
      'O ERP demorou demais para responder. Tente de novo.',
    ],
    [
      'SEM_RESPOSTA com outro status',
      new GatewayError(408, 'SEM_RESPOSTA', DETALHE, 'x'),
      HttpStatus.GATEWAY_TIMEOUT,
      'O ERP demorou demais para responder. Tente de novo.',
    ],
    [
      'não configurado',
      new GatewayError(0, 'NAO_CONFIGURADO', null, 'API Gateway do Sankhya não configurada.'),
      HttpStatus.SERVICE_UNAVAILABLE,
      'A integração com o ERP não está configurada.',
    ],
    [
      '429 do Gateway',
      new GatewayError(429, 'TOO_MANY_REQUESTS', DETALHE, 'Gateway 429: rate limit'),
      HttpStatus.SERVICE_UNAVAILABLE,
      'O ERP está ocupado agora. Tente de novo em instantes.',
    ],
    [
      '400 do Gateway',
      new GatewayError(400, 'BAD_REQUEST', DETALHE, `Gateway 400: ${DETALHE}`),
      HttpStatus.BAD_GATEWAY,
      'O ERP recusou ou falhou: tente de novo',
    ],
    [
      '500 do Gateway',
      new GatewayError(500, null, DETALHE, `Gateway 500: ${DETALHE}`),
      HttpStatus.BAD_GATEWAY,
      'O ERP recusou ou falhou: tente de novo',
    ],
    [
      'integração sem permissão no cadastro',
      new GatewayError(200, 'LOAD_RECORDS', 'Não autorizado', 'loadRecords Financeiro: Não autorizado'),
      HttpStatus.BAD_GATEWAY,
      'A integração não tem permissão para ler este dado no ERP. Avise o administrador.',
    ],
    [
      'serviço recusado (BoletoSP)',
      new GatewayError(200, 'BOLETO_SP', DETALHE, 'BoletoSP: sem chave do arquivo'),
      HttpStatus.BAD_GATEWAY,
      'O ERP recusou ou falhou: tente de novo',
    ],
  ])('%s: status e texto fixos, detalhe só no log', (_nome, erro, esperado, texto) => {
    const { host, status, json } = criarHost();

    filter.catch(erro, host);

    expect(status).toHaveBeenCalledWith(esperado);
    const body = json.mock.calls[0][0];
    expect(body).toEqual({ status: 'exception', trace_id: expect.stringMatching(UUID_V4), show: true, error: texto });
    expect(JSON.stringify(body)).not.toMatch(/ORA-|Oracle|Sankhya|CRUDServiceProvider|Gateway/i);

    // O detalhe original vai para o log e o Sentry com o mesmo trace_id.
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0][0]).toContain(`-> ${esperado} trace=${body.trace_id}`);
    expect(errorSpy.mock.calls[0][1]).toContain(erro.message);
    expect(sentrySpy).toHaveBeenCalledWith(erro, expect.objectContaining({ tags: expect.objectContaining({ trace_id: body.trace_id }) }));
  });
});

describe('Rotas públicas /api/public/products e /api/customers/cep/:cep (B2B-18)', () => {
  let app: INestApplication;
  /** Consultas ao espelho no Postgres: o texto SQL e os parâmetros separados. */
  const consultas: { sql: string; valores: unknown[] }[] = [];

  const prisma = {
    $queryRaw: jest.fn(async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      const q = Prisma.sql(partes, ...valores);
      consultas.push({ sql: q.sql, valores: q.values });
      return [];
    }),
  };

  const productImages = {
    capas: jest.fn(async () => new Map()),
    galeria: jest.fn(async () => []),
  };

  beforeAll(async () => {
    // O espelho é por origem (Gateway em uso): sem credenciais a busca nem consulta.
    definirGateway({ ambiente: 'sandbox', clientId: 'teste', clientSecret: 's', xToken: 't' });
    const modulo = await Test.createTestingModule({
      controllers: [PublicCatalogController, CustomerController],
      providers: [
        PublicCatalogService,
        ProductService,
        CustomerService,
        BuscaProdutosService,
        UserPayloadBuilder,
        { provide: PrismaService, useValue: prisma },
        { provide: CatalogoErpService, useValue: { similaresDe: jest.fn(async () => []) } },
        { provide: CatalogoConfigService, useValue: { locaisVenda: jest.fn(async () => null) } },
        { provide: ProductImageService, useValue: productImages },
        { provide: AcessoService, useValue: {} },
        { provide: TokenService, useValue: {} },
        { provide: ClientesErpService, useValue: {} },
        { provide: ClientesEntregaService, useValue: {} },
        {
          // CEP real do serviço: nenhum cliente do ERP no CEP e o ViaCEP diz "erro".
          provide: ClientesGravacaoService,
          useFactory: () => {
            const g = new ClientesGravacaoService(
              {} as any,
              { primeiro: async () => null } as any,
              {} as any,
            );
            g.fetch = async () => new Response(JSON.stringify({ erro: true }), { status: 200 });
            return g;
          },
        },
      ],
    }).compile();

    app = modulo.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    _reiniciarGatewayParaTeste();
  });

  beforeEach(() => {
    consultas.length = 0;
    (app.get(PublicCatalogService) as any).cache.clear();
    prisma.$queryRaw.mockClear();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    (Sentry.captureException as jest.Mock).mockClear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('GET /api/public/products?search=x-- manda o termo só como parâmetro, nunca no texto do SQL', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/public/products?search=x--')
      .expect(200);

    expect(res.body.status).toBe('success');
    expect(consultas.length).toBeGreaterThan(0);
    for (const { sql } of consultas) {
      expect(sql).not.toMatch(/x--/i);
      expect(sql).not.toMatch(/'[^']*--[^']*'/);
      expect(sql).not.toMatch(/'[^']*\/\*[^']*'/);
    }
    // O termo chega ao banco como valor ligado ($n).
    expect(consultas.some((c) => c.valores.some((v) => String(v).includes('X')))).toBe(true);
    expect(JSON.stringify(res.body)).not.toMatch(/ORA-|Oracle/i);
  });

  it('GET /api/public/products?search=x-- não vaza ORA-01756 se o ERP ainda assim retornar erro Oracle', async () => {
    const errorSpy = jest.spyOn(Logger.prototype, 'error');
    prisma.$queryRaw.mockRejectedValueOnce(
      new InternalServerErrorException(
        'ORA-01756: string entre aspas nao finalizada adequadamente',
      ),
    );

    const res = await request(app.getHttpServer())
      .get('/api/public/products?search=x--')
      .expect(500);

    expect(res.body).toEqual({
      status: 'exception',
      trace_id: expect.stringMatching(UUID_V4),
      show: false,
      error: 'Erro interno',
    });
    expect(JSON.stringify(res.body)).not.toMatch(/ORA-|Oracle/i);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining(`trace=${res.body.trace_id}`),
      expect.stringContaining('ORA-01756'),
    );
  });

  it('GET /api/customers/cep/00000000 (só zeros) retorna 400 sem consultar', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/customers/cep/00000000')
      .expect(400);

    expect(res.body).toEqual({
      status: 'bad_request',
      trace_id: expect.stringMatching(UUID_V4),
      show: true,
      error: 'CEP inválido',
    });
  });

  it('GET /api/customers/cep/99999999 (inexistente) retorna 404 com texto neutro sem mencionar Sankhya', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/customers/cep/99999999')
      .expect(404);

    expect(res.body).toEqual({
      status: 'not_found',
      trace_id: expect.stringMatching(UUID_V4),
      show: true,
      error: 'CEP não encontrado',
    });
    expect(JSON.stringify(res.body)).not.toMatch(/Sankhya|Oracle|ORA-/i);
  });
});
