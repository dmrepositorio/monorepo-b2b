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
import {
  ParceiroEndereco,
  SankhyaRepository,
  TABELA_CHECKIN,
} from '../sankhya/sankhya.repository';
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

describe('CheckinService (B2B-41)', () => {
  const repo = {
    proximoCodchk: jest.fn(),
    findCheckins: jest.fn(),
  };
  const sankhya = {
    queryFirst: jest.fn(),
    saveRecord: jest.fn(),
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
    repo.proximoCodchk.mockResolvedValue(500);
    sankhya.saveRecord.mockResolvedValue({});

    service = new CheckinService(
      repo as any,
      sankhya as any,
      geocode as any,
      fotos as any,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('repassa parceiro pré-lido ao GeocodeService, paraleliza MinIO + proximoCodchk e dispensa ALL_TAB_COLUMNS sem justificativa', async () => {
    const parceiro = criarParceiro();
    const dUpload = deferred<string>();
    const dCodchk = deferred<number>();

    fotos.enviar.mockReturnValueOnce(dUpload.promise);
    repo.proximoCodchk.mockReturnValueOnce(dCodchk.promise);

    const promessa = service.registrar(criarDto(), {} as any, parceiro);

    // Aguarda microtasks de analisar + geocode.
    await new Promise((r) => setImmediate(r));

    expect(geocode.doCliente).toHaveBeenCalledWith(2001, parceiro);
    // Upload da foto e leitura do próximo CODCHK devem estar ambos em voo.
    expect(fotos.enviar).toHaveBeenCalledTimes(1);
    expect(repo.proximoCodchk).toHaveBeenCalledTimes(1);
    expect(sankhya.queryFirst).not.toHaveBeenCalled();

    dUpload.resolve('2001/2026-12/foto-paralela.jpg');
    dCodchk.resolve(777);

    const res = await promessa;

    expect(res).toMatchObject({
      codchk: 777,
      validado: true,
      distancia_metros: 0,
      justificado: false,
    });
    expect(sankhya.queryFirst).not.toHaveBeenCalled();
    expect(sankhya.saveRecord).toHaveBeenCalledTimes(1);
    expect(sankhya.saveRecord).toHaveBeenCalledWith(
      TABELA_CHECKIN,
      expect.objectContaining({
        CODCHK: 777,
        CODPARC: 2001,
        CODVEND: 301,
        JUSTIF: null,
        FOTO: 'S',
      }),
    );
    expect(fotos.descartar).not.toHaveBeenCalled();
    expect(fotos.gravar).toHaveBeenCalledWith(
      777,
      2001,
      301,
      '2001/2026-12/foto-paralela.jpg',
      expect.anything(),
      { latitude: -16.6869, longitude: -49.2648 },
    );
  });

  it('não consulta ALL_TAB_COLUMNS quando justificativa cabe nos 100 bytes originais', async () => {
    const res = await service.registrar(
      criarDto({
        latitude: -16.72,
        longitude: -49.3,
        justificativa: 'Cliente mudou de porta no mesmo quarteirão.',
      }),
      {} as any,
    );

    expect(res.justificado).toBe(true);
    expect(sankhya.queryFirst).not.toHaveBeenCalled();
    expect(sankhya.saveRecord).toHaveBeenCalledWith(
      TABELA_CHECKIN,
      expect.objectContaining({
        JUSTIF: 'Cliente mudou de porta no mesmo quarteirão.',
      }),
    );
  });

  it('consulta ALL_TAB_COLUMNS em paralelo com proximoCodchk apenas quando justificativa passa de 100 bytes e corta por UTF-8', async () => {
    const dCodchk = deferred<number>();
    const dTamanho = deferred<{ tamanho: number }>();

    repo.proximoCodchk.mockReturnValueOnce(dCodchk.promise);
    sankhya.queryFirst.mockReturnValueOnce(dTamanho.promise);

    const justificativaLonga = 'Justificativa com acentuação '.repeat(6); // > 100 bytes
    const promessa = service.registrar(
      criarDto({
        latitude: -16.72,
        longitude: -49.3,
        justificativa: justificativaLonga,
      }),
      {} as any,
    );

    await new Promise((r) => setImmediate(r));

    expect(repo.proximoCodchk).toHaveBeenCalledTimes(1);
    expect(sankhya.queryFirst).toHaveBeenCalledTimes(1);
    expect(sankhya.queryFirst.mock.calls[0][0]).toContain('ALL_TAB_COLUMNS');

    dCodchk.resolve(800);
    dTamanho.resolve({ tamanho: 120 });

    await promessa;

    const payloadSalvo = sankhya.saveRecord.mock.calls[0][1];
    expect(Buffer.byteLength(payloadSalvo.JUSTIF, 'utf8')).toBeLessThanOrEqual(120);
  });

  it('em GatewayTimeoutException no saveRecord: NÃO repete escrita, descarta foto no MinIO e propaga 504', async () => {
    const timeout = new GatewayTimeoutException(MENSAGEM_TIMEOUT);
    sankhya.saveRecord.mockRejectedValueOnce(timeout);

    await expect(service.registrar(criarDto(), {} as any)).rejects.toBe(timeout);

    // Sem retry cego de escrita após timeout!
    expect(sankhya.saveRecord).toHaveBeenCalledTimes(1);
    expect(repo.proximoCodchk).toHaveBeenCalledTimes(1);
    expect(fotos.descartar).toHaveBeenCalledTimes(1);
    expect(fotos.descartar).toHaveBeenCalledWith('2001/2026-12/foto-1.jpg');
    expect(fotos.gravar).not.toHaveBeenCalled();
  });

  it('em GatewayTimeoutException no proximoCodchk: descarta foto já enviada ao MinIO, não chama saveRecord e propaga 504', async () => {
    const timeout = new GatewayTimeoutException(MENSAGEM_TIMEOUT);
    const dUpload = deferred<string>();
    fotos.enviar.mockReturnValueOnce(dUpload.promise);
    repo.proximoCodchk.mockRejectedValueOnce(timeout);

    const promessa = service.registrar(criarDto(), {} as any);
    // Mesmo quando o upload conclui após o erro do ERP, a foto deve ser descartada.
    dUpload.resolve('2001/2026-12/foto-orfa.jpg');

    await expect(promessa).rejects.toBe(timeout);

    expect(sankhya.saveRecord).not.toHaveBeenCalled();
    expect(fotos.descartar).toHaveBeenCalledTimes(1);
    expect(fotos.descartar).toHaveBeenCalledWith('2001/2026-12/foto-orfa.jpg');
    expect(fotos.gravar).not.toHaveBeenCalled();
  });

  it('em colisão ORA-00001 no saveRecord: repete com novo proximoCodchk e conclui sem descartar a foto', async () => {
    repo.proximoCodchk.mockResolvedValueOnce(900).mockResolvedValueOnce(901);
    sankhya.saveRecord
      .mockRejectedValueOnce(new BadRequestException('ORA-00001: unique constraint violated'))
      .mockResolvedValueOnce({});

    const res = await service.registrar(criarDto(), {} as any);

    expect(res.codchk).toBe(902);
    expect(sankhya.saveRecord).toHaveBeenCalledTimes(2);
    expect(repo.proximoCodchk).toHaveBeenCalledTimes(2);
    expect(fotos.descartar).not.toHaveBeenCalled();
  });

  it('em falha do upload no MinIO: propaga o erro sem chamar saveRecord nem descartar foto', async () => {
    const erroMinio = new Error('MinIO indisponível');
    const dCodchk = deferred<number>();
    fotos.enviar.mockRejectedValueOnce(erroMinio);
    repo.proximoCodchk.mockReturnValueOnce(dCodchk.promise);

    await expect(service.registrar(criarDto(), {} as any)).rejects.toBe(erroMinio);

    // Rejeição tardia de proximoCodchk não deve gerar unhandledRejection.
    dCodchk.reject(new GatewayTimeoutException(MENSAGEM_TIMEOUT));
    await new Promise((r) => setImmediate(r));

    expect(sankhya.saveRecord).not.toHaveBeenCalled();
    expect(fotos.descartar).not.toHaveBeenCalled();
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
      if (/max\(CODCHK\)/i.test(sql)) {
        return { proximo: 1200 };
      }
      return null;
    }),
    saveRecord: jest.fn(async () => ({})),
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

    const consultasTgfpar = sqls.filter((s) => /from TGFPAR p/i.test(s));
    expect(consultasTgfpar).toHaveLength(1);
    expect(consultasTgfpar[0]).toContain('p.CODVEND = 301');
    expect(sqls.filter((s) => /ALL_TAB_COLUMNS/i.test(s))).toHaveLength(0);
    expect(sankhya.saveRecord).toHaveBeenCalledTimes(1);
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
    expect(sankhya.saveRecord).not.toHaveBeenCalled();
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
    expect(sqls.filter((s) => /from TGFPAR p/i.test(s))).toHaveLength(1);
  });

  it('GatewayTimeoutException no saveRecord retorna HTTP 504 amigável sem vazar detalhes internos e descarta a foto no MinIO', async () => {
    sankhya.saveRecord.mockRejectedValueOnce(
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
    expect(JSON.stringify(res.body)).not.toMatch(
      /Sankhya|Oracle|ORA-|AD_CHECKINB2B|CRUDServiceProvider|stack/i,
    );
    expect(sankhya.saveRecord).toHaveBeenCalledTimes(1);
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
    expect(sankhya.saveRecord).not.toHaveBeenCalled();
  });
});
