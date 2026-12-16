import 'reflect-metadata';
import {
  BadRequestException,
  GatewayTimeoutException,
  INestApplication,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as Sentry from '@sentry/node';
import { CheckinController } from './checkin.controller';
import { CheckinService } from './checkin.service';
import { CheckinFotoService, FotoAnalisada } from './checkin-foto.service';
import { GeocodeService } from './geocode.service';
import { CreateCheckinDto } from './dto/checkin.dto';
import { ParceiroEndereco, SankhyaRepository } from '../sankhya/sankhya.repository';
import { CheckinStore } from './checkin.store';
import { SankhyaService } from '../sankhya/sankhya.service';
import { SettingsService } from '../settings/settings.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AcessoService } from '../../common/auth/acesso.service';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PERMISSOES } from '../admin/permissions.catalog';

jest.mock('@sentry/node', () => ({
  captureException: jest.fn(),
}));

const MENSAGEM_TIMEOUT =
  'O ERP demorou demais para responder. Tente novamente em instantes.';
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function criarFotoAnalisada(): FotoAnalisada {
  return {
    buffer: Buffer.from('jpeg-ficticio'),
    mime: 'image/jpeg',
    bytes: 13,
    sha256: 'abc123',
    capturadoEm: new Date('2026-12-05T19:00:00.000Z'),
    atrasoSegundos: 5,
    cameraMarca: 'Moto',
    cameraModelo: 'G',
    exifLatitude: null,
    exifLongitude: null,
    exif: null,
  };
}

function criarDto(overrides: Partial<CreateCheckinDto> = {}): CreateCheckinDto {
  return {
    codparc: 2001,
    codvend: 301,
    latitude: -16.6869,
    longitude: -49.2648,
    registrado_em: '2026-12-05T19:00:00.000Z',
    ...overrides,
  };
}

function criarParceiro(overrides: Partial<ParceiroEndereco> = {}): ParceiroEndereco {
  return {
    codparc: 2001,
    nomeparc: 'AUTO PECAS CARTEIRA',
    latitude: '-16,6869',
    longitude: '-49,2648',
    tipo: 'RUA',
    logradouro: 'EXEMPLO',
    numend: '100',
    bairro: 'CENTRO',
    cidade: 'GOIANIA',
    uf: 'GO',
    cep: '74000000',
    ...overrides,
  };
}

describe('CheckinService — check-in gravado no B2B (#16)', () => {
  const repo = {
    findClienteResumoCheckout: jest.fn(),
    findApelidoVendedor: jest.fn(),
  };
  const store = {
    criar: jest.fn(),
    doVendedor: jest.fn(),
  };
  const geocode = {
    doCliente: jest.fn(),
  };
  const fotos = {
    analisar: jest.fn(),
    enviar: jest.fn(),
    descartar: jest.fn(),
    gravar: jest.fn(),
  };

  let service: CheckinService;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    fotos.analisar.mockResolvedValue(criarFotoAnalisada());
    fotos.enviar.mockResolvedValue('2001/2026-12/foto-1.jpg');
    fotos.descartar.mockResolvedValue(undefined);
    fotos.gravar.mockResolvedValue(undefined);
    geocode.doCliente.mockResolvedValue({
      latitude: -16.6869,
      longitude: -49.2648,
      origem: 'cadastro',
    });
    repo.findClienteResumoCheckout.mockResolvedValue({
      nomeparc: 'AUTO PECAS CARTEIRA',
      cnpj: '01735711000177',
      cidade: 'GOIANIA/GO',
    });
    repo.findApelidoVendedor.mockResolvedValue('OTAVIO');
    store.criar.mockResolvedValue(1200);

    service = new CheckinService(
      repo as any,
      store as any,
      geocode as any,
      fotos as any,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('grava na tabela checkins com nomes, coordenadas e distância em metros, e liga a foto ao codchk', async () => {
    const parceiro = criarParceiro();
    geocode.doCliente.mockResolvedValueOnce({
      latitude: -16.6869,
      longitude: -49.2658,
      origem: 'cadastro',
    });

    const r = await service.registrar(criarDto(), {} as any, parceiro);

    expect(geocode.doCliente).toHaveBeenCalledWith(2001, parceiro);
    expect(store.criar).toHaveBeenCalledWith({
      codparc: 2001,
      nomeparc: 'AUTO PECAS CARTEIRA',
      cliente_cnpj: '01735711000177',
      codvend: 301,
      nomevend: 'OTAVIO',
      registrado_em: new Date('2026-12-05T19:00:00.000Z'),
      latitude: -16.6869,
      longitude: -49.2648,
      latitude_cliente: -16.6869,
      longitude_cliente: -49.2658,
      distancia_metros: 107,
      justificativa: null,
    });
    expect(fotos.gravar).toHaveBeenCalledWith(
      1200,
      2001,
      301,
      '2001/2026-12/foto-1.jpg',
      expect.anything(),
      { latitude: -16.6869, longitude: -49.2648 },
    );
    expect(r).toMatchObject({ codchk: 1200, validado: true, distancia_metros: 107, justificado: false });
  });

  it('sem coordenada do cliente e com justificativa: grava distância nula e corta o texto em 500 caracteres', async () => {
    geocode.doCliente.mockResolvedValueOnce(null);
    const longa = 'x'.repeat(600);

    const r = await service.registrar(criarDto({ justificativa: longa }), {} as any, criarParceiro());

    const dados = store.criar.mock.calls[0][0];
    expect(dados.distancia_metros).toBeNull();
    expect(dados.latitude_cliente).toBeNull();
    expect(dados.longitude_cliente).toBeNull();
    expect(dados.justificativa).toHaveLength(500);
    expect(r).toMatchObject({ validado: false, justificado: true, distancia_metros: null });
  });

  it('fora do raio sem justificativa: recusa antes de subir a foto ou gravar', async () => {
    geocode.doCliente.mockResolvedValueOnce({ latitude: -16.7, longitude: -49.3, origem: 'cadastro' });

    await expect(service.registrar(criarDto(), {} as any, criarParceiro())).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(fotos.enviar).not.toHaveBeenCalled();
    expect(store.criar).not.toHaveBeenCalled();
  });

  it('falha ao gravar o check-in: descarta a foto enviada e propaga o erro', async () => {
    store.criar.mockRejectedValueOnce(new Error('banco fora'));

    await expect(service.registrar(criarDto(), {} as any, criarParceiro())).rejects.toThrow('banco fora');
    expect(fotos.descartar).toHaveBeenCalledWith('2001/2026-12/foto-1.jpg');
    expect(fotos.gravar).not.toHaveBeenCalled();
  });

  it('falha no upload da foto: propaga sem gravar o check-in', async () => {
    fotos.enviar.mockRejectedValueOnce(new Error('armazenamento fora'));

    await expect(service.registrar(criarDto(), {} as any, criarParceiro())).rejects.toThrow(
      'armazenamento fora',
    );
    expect(store.criar).not.toHaveBeenCalled();
    expect(fotos.descartar).not.toHaveBeenCalled();
  });

  it('ERP sem resposta para os nomes: grava mesmo assim, com o nome do cliente já lido', async () => {
    repo.findClienteResumoCheckout.mockRejectedValueOnce(new GatewayTimeoutException(MENSAGEM_TIMEOUT));
    repo.findApelidoVendedor.mockRejectedValueOnce(new Error('ORA-00942'));

    await service.registrar(criarDto(), {} as any, criarParceiro());

    expect(store.criar).toHaveBeenCalledWith(
      expect.objectContaining({ nomeparc: 'AUTO PECAS CARTEIRA', cliente_cnpj: null, nomevend: null }),
    );
  });

  it('histórico do vendedor sai no formato do app: hora local, metros e validado', async () => {
    store.doVendedor.mockResolvedValueOnce([
      {
        codchk: 1200,
        dhchk: '2026-12-05T16:00:00',
        codparc: 2001,
        codvend: 301,
        numlat: '-16.6869',
        numlong: '-49.2648',
        numlatparc: '-16.6869',
        numlongparc: '-49.2658',
        distancia: 0.107,
        justif: null,
        nomeparc: 'AUTO PECAS CARTEIRA',
      },
    ]);

    const lista = await service.doVendedor(301, 10);

    expect(store.doVendedor).toHaveBeenCalledWith(301, 10);
    expect(lista).toEqual([
      {
        codchk: 1200,
        codparc: 2001,
        nomeparc: 'AUTO PECAS CARTEIRA',
        codvend: 301,
        registrado_em: '2026-12-05T16:00:00',
        latitude: '-16.6869',
        longitude: '-49.2648',
        distancia_metros: 107,
        validado: true,
        justificativa: null,
      },
    ]);
  });
});

describe('POST /api/checkins — fluxo integrado, autorização e HTTP 504 (B2B-41)', () => {
  const API_KEY = 'chave-teste-b2b41';
  const TOKEN_VENDEDOR = 'token-vendedor-301';
  const TOKEN_ADMIN = 'token-admin-1';
  const CODVEND_PROPRIO = 301;
  const CODPARC_CARTEIRA = 2001;
  const CODPARC_TERCEIRO = 9999;

  let app: INestApplication;
  const sqls: string[] = [];

  const sankhya = {
    query: jest.fn(async (sql: string) => {
      sqls.push(sql);
      return [];
    }),
    queryFirst: jest.fn(async (sql: string) => {
      sqls.push(sql);
      if (/from TGFPAR p/i.test(sql)) {
        const matchParc = /p\.CODPARC\s*=\s*(\d+)/i.exec(sql);
        const codparc = Number(matchParc?.[1] ?? 0);
        const temCarteira = /p\.CODVEND\s*=\s*301/i.test(sql);
        if (codparc === CODPARC_CARTEIRA && (!/p\.CODVEND/i.test(sql) || temCarteira)) {
          return criarParceiro({ codparc: CODPARC_CARTEIRA });
        }
        return null;
      }
      return null;
    }),
  };

  const fotoService = {
    analisar: jest.fn(async () => criarFotoAnalisada()),
    enviar: jest.fn(async () => '2001/2026-12/foto-http.jpg'),
    descartar: jest.fn(async () => undefined),
    gravar: jest.fn(async () => undefined),
    doVendedor: jest.fn(async () => []),
  };

  const usuarios: Record<string, any> = {
    '2': {
      id: 2n,
      name: 'Vendedor Teste',
      email: 'vendedor@teste.invalid',
      role: 'vendedor',
      released: true,
      permissions: [{ permission: PERMISSOES.CHECKIN_REGISTRAR }],
      user_integrations: [
        { type: 'vendor', seller_code: CODVEND_PROPRIO, erp_sync_id: '50' },
      ],
    },
    '3': {
      id: 3n,
      name: 'Admin Teste',
      email: 'admin@teste.invalid',
      role: 'admin',
      released: true,
      permissions: [],
      user_integrations: [],
    },
  };

  const prisma = {
    checkins: {
      create: jest.fn(async (_args: any) => ({ codchk: 1200 })),
      findMany: jest.fn(async () => []),
    },
    users: {
      findUnique: jest.fn(async ({ where }: { where: { id: number | bigint } }) => {
        return usuarios[String(where.id)] ?? null;
      }),
    },
  };

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      if (token === TOKEN_VENDEDOR) {
        return { sid: 'sid-vend', userId: 2, codvend: CODVEND_PROPRIO };
      }
      if (token === TOKEN_ADMIN) {
        return { sid: 'sid-adm', userId: 3, codvend: null };
      }
      return null;
    }),
  };

  const auth = (token: string) => ({
    'X-API-KEY': API_KEY,
    Authorization: `Bearer ${token}`,
  });

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;

    const modulo = await Test.createTestingModule({
      controllers: [CheckinController],
      providers: [
        CheckinService,
        CheckinStore,
        GeocodeService,
        SankhyaRepository,
        AcessoService,
        { provide: SankhyaService, useValue: sankhya },
        { provide: CheckinFotoService, useValue: fotoService },
        {
          provide: SettingsService,
          useValue: { chaveGoogleGeocoding: jest.fn(async () => ({ chave: null })) },
        },
        { provide: PrismaService, useValue: prisma },
        { provide: TokenService, useValue: tokens },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    app = modulo.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    sqls.length = 0;
    jest.clearAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    (Sentry.captureException as jest.Mock).mockClear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('vendedor em cliente da carteira consulta TGFPAR apenas 1 vez (autorização + endereço juntos) e retorna HTTP 200', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/checkins')
      .set(auth(TOKEN_VENDEDOR))
      .field('codparc', String(CODPARC_CARTEIRA))
      .field('codvend', String(CODVEND_PROPRIO))
      .field('latitude', '-16.6869')
      .field('longitude', '-49.2648')
      .attach('foto', Buffer.from('jpeg-ficticio'), {
        filename: 'fachada.jpg',
        contentType: 'image/jpeg',
      })
      .expect(200);

    expect(res.body.status).toBe('success');
    expect(res.body.data).toMatchObject({
      codchk: 1200,
      validado: true,
      justificado: false,
    });

    // Autorização e endereço numa consulta só; a outra é o nome e o CNPJ
    // guardados no check-in.
    const daCarteira = sqls.filter((s) => /from TGFPAR p/i.test(s) && /p\.CODVEND/i.test(s));
    expect(daCarteira).toHaveLength(1);
    expect(daCarteira[0]).toContain('p.CODVEND = 301');
    // Nada é gravado nem lido em tabela de check-in do ERP.
    expect(sqls.filter((s) => /CHECKIN/i.test(s))).toHaveLength(0);
    expect(prisma.checkins.create).toHaveBeenCalledTimes(1);
    expect(prisma.checkins.create.mock.calls[0][0]).toMatchObject({
      data: { codparc: 2001, codvend: 301, nomeparc: 'AUTO PECAS CARTEIRA' },
    });
  });

  it('vendedor em cliente fora da carteira recebe HTTP 403 sem consultar visitas, subir foto ou gravar', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/checkins')
      .set(auth(TOKEN_VENDEDOR))
      .field('codparc', String(CODPARC_TERCEIRO))
      .field('codvend', String(CODVEND_PROPRIO))
      .field('latitude', '-16.6869')
      .field('longitude', '-49.2648')
      .attach('foto', Buffer.from('jpeg-ficticio'), {
        filename: 'fachada.jpg',
        contentType: 'image/jpeg',
      })
      .expect(403);

    expect(res.body.error).toBe('Este cliente não está na sua carteira.');
    expect(fotoService.analisar).not.toHaveBeenCalled();
    expect(fotoService.enviar).not.toHaveBeenCalled();
    expect(sankhya.query).not.toHaveBeenCalled();
    expect(prisma.checkins.create).not.toHaveBeenCalled();
  });

  it('admin (back office) lê endereço via GeocodeService e conclui check-in com HTTP 200', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/checkins')
      .set(auth(TOKEN_ADMIN))
      .field('codparc', String(CODPARC_CARTEIRA))
      .field('codvend', String(CODVEND_PROPRIO))
      .field('latitude', '-16.6869')
      .field('longitude', '-49.2648')
      .attach('foto', Buffer.from('jpeg-ficticio'), {
        filename: 'fachada.jpg',
        contentType: 'image/jpeg',
      })
      .expect(200);

    expect(res.body.data.codchk).toBe(1200);
    expect(prisma.checkins.create).toHaveBeenCalledTimes(1);
  });

  it('falha ao gravar o check-in retorna erro sem vazar detalhes internos e descarta a foto', async () => {
    prisma.checkins.create.mockRejectedValueOnce(
      new Error('connect ECONNREFUSED postgres:5432 PrismaClientKnownRequestError'),
    );

    const res = await request(app.getHttpServer())
      .post('/api/checkins')
      .set(auth(TOKEN_VENDEDOR))
      .field('codparc', String(CODPARC_CARTEIRA))
      .field('codvend', String(CODVEND_PROPRIO))
      .field('latitude', '-16.6869')
      .field('longitude', '-49.2648')
      .attach('foto', Buffer.from('jpeg-ficticio'), {
        filename: 'fachada.jpg',
        contentType: 'image/jpeg',
      })
      .expect(500);

    expect(res.body).toMatchObject({
      status: 'exception',
      trace_id: expect.stringMatching(UUID_V4),
      show: false,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/ECONNREFUSED|postgres|Prisma|stack/i);
    expect(prisma.checkins.create).toHaveBeenCalledTimes(1);
    expect(fotoService.descartar).toHaveBeenCalledTimes(1);
    expect(fotoService.descartar).toHaveBeenCalledWith('2001/2026-12/foto-http.jpg');
    expect(fotoService.gravar).not.toHaveBeenCalled();
  });

  it('GatewayTimeoutException na verificação da carteira retorna HTTP 504 amigável sem subir foto', async () => {
    sankhya.queryFirst.mockRejectedValueOnce(
      new GatewayTimeoutException(MENSAGEM_TIMEOUT),
    );

    const res = await request(app.getHttpServer())
      .post('/api/checkins')
      .set(auth(TOKEN_VENDEDOR))
      .field('codparc', String(CODPARC_CARTEIRA))
      .field('codvend', String(CODVEND_PROPRIO))
      .field('latitude', '-16.6869')
      .field('longitude', '-49.2648')
      .attach('foto', Buffer.from('jpeg-ficticio'), {
        filename: 'fachada.jpg',
        contentType: 'image/jpeg',
      })
      .expect(504);

    expect(res.body).toEqual({
      status: 'exception',
      trace_id: expect.stringMatching(UUID_V4),
      show: false,
      error: MENSAGEM_TIMEOUT,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/Sankhya|Oracle|ORA-|TGFPAR/i);
    expect(fotoService.enviar).not.toHaveBeenCalled();
    expect(fotoService.descartar).not.toHaveBeenCalled();
    expect(prisma.checkins.create).not.toHaveBeenCalled();
  });
});
