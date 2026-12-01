import 'reflect-metadata';
import {
  GatewayTimeoutException,
  INestApplication,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ProductGroupController } from './product-group.controller';
import { ProductGroupService } from './product-group.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';

/**
 * Cache em memória de GET /product-groups (B2B-7).
 *
 * O repositório é trocado por um `jest.fn`: o que se testa é quantas vezes o
 * service vai ao ERP, não a query. O caso do 504 sobe a rota de ponta a ponta
 * (guard de API key, filtro e interceptor globais de verdade).
 */

const API_KEY = 'chave-de-teste';
const MENSAGEM_TIMEOUT =
  'O ERP demorou demais para responder. Tente novamente em instantes.';
const DOZE_HORAS = 12 * 60 * 60 * 1000;

const GRUPOS = [
  { codgrupoprod: 20100, descrgrupoprod: 'FREIOS', codgrupai: 10000, grau: 2, analitico: 'N' },
  { codgrupoprod: 30100, descrgrupoprod: 'FREIOS', codgrupai: 30000, grau: 2, analitico: 'N' },
  { codgrupoprod: 20200, descrgrupoprod: 'ACESSÓRIOS', codgrupai: 10000, grau: 2, analitico: 'N' },
];

const ESPERADO = {
  grau: 2,
  categorias: [
    { nome: 'ACESSÓRIOS', codigo: 20200, codigos: [20200] },
    { nome: 'FREIOS', codigo: 20100, codigos: [20100, 30100] },
  ],
};

function montar() {
  const repo = { listarGruposProduto: jest.fn().mockResolvedValue(GRUPOS) };
  const service = new ProductGroupService(repo as unknown as SankhyaRepository);
  return { repo, service };
}

describe('ProductGroupService — cache em memória', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('(a) 1ª chamada vai ao repo, a 2ª igual não vai', async () => {
    const { repo, service } = montar();

    expect(await service.list({})).toEqual(ESPERADO);
    expect(await service.list({})).toEqual(ESPERADO);

    expect(repo.listarGruposProduto).toHaveBeenCalledTimes(1);
    expect(repo.listarGruposProduto).toHaveBeenCalledWith({
      grau: 2,
      codgrupai: undefined,
      somenteCatalogo: undefined,
    });
  });

  it('(b) chaves diferentes (grau, codgrupai, somente_catalogo) não se misturam', async () => {
    const { repo, service } = montar();
    repo.listarGruposProduto.mockImplementation(async (p: any) => [
      {
        codgrupoprod: p.grau * 1000 + (p.codgrupai ?? 0) + (p.somenteCatalogo === false ? 1 : 0),
        descrgrupoprod: `G${p.grau}-${p.codgrupai ?? 'x'}-${p.somenteCatalogo}`,
        codgrupai: p.codgrupai ?? null,
        grau: p.grau,
        analitico: 'N',
      },
    ]);

    const a = await service.list({ grau: 2 });
    const b = await service.list({ grau: 3 });
    const c = await service.list({ grau: 2, codgrupai: 10 });
    const d = await service.list({ grau: 2, somenteCatalogo: false });

    expect(repo.listarGruposProduto).toHaveBeenCalledTimes(4);
    expect(new Set([a, b, c, d].map((r) => r.categorias[0].nome)).size).toBe(4);
    expect(b.grau).toBe(3);

    // Cada uma volta do próprio cache.
    expect(await service.list({ grau: 2, codgrupai: 10 })).toEqual(c);
    expect(await service.list({ grau: 2, somenteCatalogo: false })).toEqual(d);
    expect(repo.listarGruposProduto).toHaveBeenCalledTimes(4);
  });

  it('(c) duas chamadas simultâneas a frio fazem UMA consulta', async () => {
    const { repo, service } = montar();
    let soltar!: (v: unknown) => void;
    repo.listarGruposProduto.mockReturnValue(new Promise((r) => (soltar = r)));

    const p1 = service.list({});
    const p2 = service.list({});
    soltar(GRUPOS);

    expect(await p1).toEqual(ESPERADO);
    expect(await p2).toEqual(ESPERADO);
    expect(repo.listarGruposProduto).toHaveBeenCalledTimes(1);
  });

  it('(d) depois do TTL de 12h consulta de novo', async () => {
    jest.useFakeTimers();
    const { repo, service } = montar();

    await service.list({});
    jest.advanceTimersByTime(DOZE_HORAS - 1);
    await service.list({});
    expect(repo.listarGruposProduto).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(2);
    await service.list({});
    expect(repo.listarGruposProduto).toHaveBeenCalledTimes(2);
  });

  it('(e) erro do repo não fica em cache e a chamada seguinte tenta de novo', async () => {
    const { repo, service } = montar();
    repo.listarGruposProduto.mockRejectedValueOnce(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );

    await expect(service.list({})).rejects.toBeInstanceOf(GatewayTimeoutException);
    expect(await service.list({})).toEqual(ESPERADO);
    expect(repo.listarGruposProduto).toHaveBeenCalledTimes(2);
  });

  it('(f) erro do repo com valor vencido em cache devolve o vencido e avisa', async () => {
    jest.useFakeTimers();
    const { repo, service } = montar();

    await service.list({});
    jest.advanceTimersByTime(DOZE_HORAS + 1);
    repo.listarGruposProduto.mockRejectedValueOnce(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );

    expect(await service.list({})).toEqual(ESPERADO);
    expect(repo.listarGruposProduto).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('cache vencido');

    // O vencido não renovou o prazo: a próxima tenta o ERP de novo.
    await service.list({});
    expect(repo.listarGruposProduto).toHaveBeenCalledTimes(3);
  });

  it('(h) guarda no máximo 200 chaves e descarta a mais antiga', async () => {
    const { repo, service } = montar();

    for (let cod = 1; cod <= 201; cod++) await service.list({ codgrupai: cod });
    expect(repo.listarGruposProduto).toHaveBeenCalledTimes(201);
    expect((service as any).cache.size).toBe(200);

    // A mais nova continua no cache; a 1ª (mais antiga) saiu.
    await service.list({ codgrupai: 201 });
    expect(repo.listarGruposProduto).toHaveBeenCalledTimes(201);
    await service.list({ codgrupai: 1 });
    expect(repo.listarGruposProduto).toHaveBeenCalledTimes(202);
    expect((service as any).cache.size).toBe(200);
  });
});

describe('GET /product-groups — ERP lento', () => {
  let app: INestApplication;
  const repo = { listarGruposProduto: jest.fn() };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    const modulo = await Test.createTestingModule({
      controllers: [ProductGroupController],
      providers: [
        ProductGroupService,
        { provide: SankhyaRepository, useValue: repo },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
      ],
    }).compile();

    app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('(g) sem cache e ERP além do limite: 504 com a mensagem amigável, não 500', async () => {
    repo.listarGruposProduto.mockRejectedValueOnce(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );

    const res = await request(app.getHttpServer())
      .get('/product-groups')
      .set('X-API-KEY', API_KEY);

    expect(res.status).toBe(504);
    expect(res.body).toEqual({
      status: 'exception',
      trace_id: expect.any(String),
      show: false,
      error: MENSAGEM_TIMEOUT,
    });
  });
});
