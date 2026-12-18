import 'reflect-metadata';
import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';

jest.mock('bcrypt', () => {
  const actual = jest.requireActual('bcrypt');
  return {
    ...actual,
    compare: jest.fn((...args: unknown[]) => actual.compare(...args)),
  };
});
import { UserController } from './user.controller';
import {
  CHANGE_PASSWORD_INVALID_CODE_MESSAGE,
  MIN_REDEFINE_DURATION_MS,
  REDEFINE_UNIFORM_MESSAGE,
  UserService,
} from './user.service';
import { RegisterScanDetector } from './register-scan-detector.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ContasErpService } from '../erp-gateway/contas-erp.service';
import { ClientesGravacaoService } from '../erp-gateway/clientes-gravacao.service';
import { MailService } from '../mail/mail.service';
import { SettingsService } from '../settings/settings.service';
import { CustomerService } from '../customer/customer.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { ClientIpThrottlerGuard } from '../../common/throttle/client-ip-throttler.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';

/**
 * Resposta uniforme, equalização de tempo, reserva síncrona de cooldown,
 * throttle por IP real e troca de senha uniforme em
 * POST /api/user/password/redefine/:id e PUT /api/user/password/change/:id (B2B-26).
 */

const API_KEY = 'chave-de-teste-b2b-26';

function cnpjFicticio(base8: string, filial = '0001'): string {
  const base12 = `${base8}${filial}`;
  const digito = (digitos: string, pesos: number[]) => {
    const soma = digitos
      .split('')
      .reduce((acc, ch, idx) => acc + Number(ch) * pesos[idx], 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const d1 = digito(base12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = digito(`${base12}${d1}`, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${base12}${d1}${d2}`;
}

const CNPJ_INEXISTENTE = cnpjFicticio('11222333');
const CNPJ_ELEGIVEL = cnpjFicticio('22333444');
const CNPJ_ZERO_ESQUERDA = cnpjFicticio('01784496'); // começa com 0
const CNPJ_SEM_EMAIL = cnpjFicticio('33444555');
const CNPJ_EM_COOLDOWN = cnpjFicticio('44555666');
const CNPJ_SEM_RESET = cnpjFicticio('55666777');
const CNPJ_EXPIRADO = cnpjFicticio('66777888');
const CNPJ_SEM_CODIGO = cnpjFicticio('77888999');

const EMAIL_ELEGIVEL = 'elegivel@empresa-ficticia.test';
const EMAIL_ZERO_ESQUERDA = 'zero@empresa-ficticia.test';
const EMAIL_COOLDOWN = 'cooldown@empresa-ficticia.test';
const EMAIL_SEM_RESET = 'semreset@empresa-ficticia.test';
const EMAIL_EXPIRADO = 'expirado@empresa-ficticia.test';
const EMAIL_SEM_CODIGO = 'semcodigo@empresa-ficticia.test';

function formatarCnpj(cnpj: string): string {
  return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`;
}

function estatisticas(valores: number[]) {
  const ordenados = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);
  const mediana =
    ordenados.length % 2 === 0
      ? (ordenados[meio - 1] + ordenados[meio]) / 2
      : ordenados[meio];
  const media = valores.reduce((acc, v) => acc + v, 0) / valores.length;
  return { mediana, media, min: ordenados[0], max: ordenados[ordenados.length - 1] };
}

type FakeUser = {
  id: bigint;
  email: string;
  documento: string;
  password: string | null;
  email_verified_at: Date | null;
  reset_password: boolean;
  verification_code: string | null;
  verification_expires_at: Date | null;
};

describe('POST /api/user/password/redefine/:id e PUT /api/user/password/change/:id (B2B-26)', () => {
  let app: INestApplication;
  let mailService: MailService;
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
  let entregarSpy: jest.SpyInstance;
  let usuariosPorCnpj: Record<string, FakeUser | undefined>;
  let usuariosPorId: Map<bigint, FakeUser>;
  let ipSeq = 1;
  let hashCodigoValido: string;

  const nextIp = () => `203.0.113.${ipSeq++}`;

  const prisma = {
    user_integrations: {
      findFirst: jest.fn(),
    },
    users: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  };

  const settings = {
    bloqueioEmail: jest.fn(),
    ordemSmtp: jest.fn(),
    credenciaisSmtp: jest.fn(),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    delete process.env.USER_PASSWORD_REDEFINE_THROTTLE_LIMIT;
    delete process.env.USER_PASSWORD_REDEFINE_THROTTLE_TTL_MS;
    delete process.env.THROTTLE_TRUST_PROXY_HEADERS;

    hashCodigoValido = await bcrypt.hash('654321', 10);

    const modulo = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'default', limit: 12_000, ttl: 60_000 }]),
      ],
      controllers: [UserController],
      providers: [
        UserService,
        MailService,
        RegisterScanDetector,
        { provide: SettingsService, useValue: settings },
        { provide: PrismaService, useValue: prisma },
        { provide: ContasErpService, useValue: {} },
        { provide: ClientesGravacaoService, useValue: {} },
        { provide: CustomerService, useValue: {} },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: ClientIpThrottlerGuard },
      ],
    }).compile();

    mailService = modulo.get(MailService);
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

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.USER_PASSWORD_REDEFINE_THROTTLE_LIMIT;
    delete process.env.USER_PASSWORD_REDEFINE_THROTTLE_TTL_MS;
    // Limpa estado em memória do cooldown entre testes.
    (mailService as any).ultimoCodigo.clear();

    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    entregarSpy = jest
      .spyOn(mailService as any, 'entregar')
      .mockResolvedValue(undefined);

    settings.bloqueioEmail.mockResolvedValue({ ativo: true, minutos: 10 });

    const futuro = new Date(Date.now() + 15 * 60_000);
    const passado = new Date(Date.now() - 5 * 60_000);

    const listaUsuarios: FakeUser[] = [
      {
        id: 201n,
        email: EMAIL_ELEGIVEL,
        documento: CNPJ_ELEGIVEL,
        password: 'hash-antigo',
        email_verified_at: new Date('2026-01-01T00:00:00Z'),
        reset_password: true,
        verification_code: hashCodigoValido,
        verification_expires_at: futuro,
      },
      {
        id: 202n,
        email: EMAIL_ZERO_ESQUERDA,
        documento: CNPJ_ZERO_ESQUERDA,
        password: 'hash-antigo',
        email_verified_at: new Date('2026-01-01T00:00:00Z'),
        reset_password: true,
        verification_code: hashCodigoValido,
        verification_expires_at: futuro,
      },
      {
        id: 203n,
        email: '   ',
        documento: CNPJ_SEM_EMAIL,
        password: 'hash-antigo',
        email_verified_at: new Date('2026-01-01T00:00:00Z'),
        reset_password: false,
        verification_code: null,
        verification_expires_at: null,
      },
      {
        id: 204n,
        email: EMAIL_COOLDOWN,
        documento: CNPJ_EM_COOLDOWN,
        password: 'hash-antigo',
        email_verified_at: new Date('2026-01-01T00:00:00Z'),
        reset_password: false,
        verification_code: null,
        verification_expires_at: null,
      },
      {
        id: 205n,
        email: EMAIL_SEM_RESET,
        documento: CNPJ_SEM_RESET,
        password: 'hash-antigo',
        email_verified_at: new Date('2026-01-01T00:00:00Z'),
        reset_password: false,
        verification_code: hashCodigoValido,
        verification_expires_at: futuro,
      },
      {
        id: 206n,
        email: EMAIL_EXPIRADO,
        documento: CNPJ_EXPIRADO,
        password: 'hash-antigo',
        email_verified_at: new Date('2026-01-01T00:00:00Z'),
        reset_password: true,
        verification_code: hashCodigoValido,
        verification_expires_at: passado,
      },
      {
        id: 207n,
        email: EMAIL_SEM_CODIGO,
        documento: CNPJ_SEM_CODIGO,
        password: 'hash-antigo',
        email_verified_at: new Date('2026-01-01T00:00:00Z'),
        reset_password: true,
        verification_code: null,
        verification_expires_at: null,
      },
    ];

    usuariosPorCnpj = {};
    usuariosPorId = new Map();
    for (const u of listaUsuarios) {
      usuariosPorCnpj[u.documento] = u;
      usuariosPorId.set(u.id, u);
    }

    // Marca EMAIL_COOLDOWN como já enviado recentemente no escopo 'codigo'.
    (mailService as any).ultimoCodigo.set(`codigo:${EMAIL_COOLDOWN}`, Date.now());

    prisma.user_integrations.findFirst.mockImplementation(async ({ where }: any) => {
      const doc = where?.users?.documento;
      const user = doc ? usuariosPorCnpj[doc] : undefined;
      return user ? { users: user } : null;
    });

    prisma.users.findUnique.mockImplementation(async ({ where }: any) => {
      return usuariosPorId.get(where?.id) ?? null;
    });

    prisma.users.update.mockImplementation(async ({ where, data }: any) => {
      const user = usuariosPorId.get(where.id);
      if (user) {
        Object.assign(user, data);
      }
      return user ?? {};
    });
  });

  afterEach(() => {
    logSpy.mockRestore();
    warnSpy.mockRestore();
    errorSpy.mockRestore();
    entregarSpy.mockRestore();
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  describe('R1/R2/R6/R7 — POST /api/user/password/redefine/:id uniforme', () => {
    it('retorna HTTP 200 com o mesmo contrato (usuario=CNPJ numérico, detalhes=REDEFINE_UNIFORM_MESSAGE) para inexistente, elegível, sem e-mail e em cooldown', async () => {
      const casos = [
        { cnpj: CNPJ_INEXISTENTE, motivo: 'usuario_inexistente' },
        { cnpj: CNPJ_ELEGIVEL, motivo: 'codigo_enviado' },
        { cnpj: CNPJ_SEM_EMAIL, motivo: 'sem_email_cadastrado' },
        { cnpj: CNPJ_EM_COOLDOWN, motivo: 'cooldown' },
      ];

      for (const caso of casos) {
        logSpy.mockClear();
        const res = await http()
          .post(`/api/user/password/redefine/${caso.cnpj}`)
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', nextIp());

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
          status: 'success',
          data: {
            usuario: Number(caso.cnpj),
            detalhes: REDEFINE_UNIFORM_MESSAGE,
          },
        });

        const serializado = JSON.stringify(res.body);
        expect(serializado).not.toContain('Usuário não encontrado');
        expect(serializado).not.toContain('empresa-ficticia.test');
        expect(serializado).not.toContain('***');
        expect(serializado).not.toContain('@');
        // Nunca vaza id interno (201..207)
        expect(res.body.data.usuario).toBe(Number(caso.cnpj));
        expect(res.body.data.usuario).not.toBe(201);
        expect(res.body.data.usuario).not.toBe(203);
        expect(res.body.data.usuario).not.toBe(204);

        const logs = logSpy.mock.calls.map((c) => String(c[0])).join('\n');
        expect(logs).toContain(`motivo=${caso.motivo}`);
        expect(logs).not.toContain(caso.cnpj);
        expect(logs).not.toContain('empresa-ficticia.test');
      }
    });

    it('aceita CNPJ formatado e CNPJ começando com zero (compatível com num/int do Flutter)', async () => {
      const res = await http()
        .post(`/api/user/password/redefine/${encodeURIComponent(formatarCnpj(CNPJ_ZERO_ESQUERDA))}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp());

      expect(res.status).toBe(200);
      expect(typeof res.body.data.usuario).toBe('number');
      expect(res.body.data.usuario).toBe(Number(CNPJ_ZERO_ESQUERDA));
      expect(res.body.data.detalhes).toBe(REDEFINE_UNIFORM_MESSAGE);
      expect(entregarSpy).toHaveBeenCalledTimes(1);
      expect(entregarSpy.mock.calls[0][0]).toBe(EMAIL_ZERO_ESQUERDA);
    });

    it('rejeita formato inválido (CPF, texto, menos de 14 dígitos, DV inválido) com 400 "Documento inválido" sem consultar o banco', async () => {
      const invalidos = [
        '12345678909', // CPF (11 dígitos)
        '1234567890123', // 13 dígitos
        '00000000000000', // dígitos repetidos
        '11222333000199', // DV inválido
        'sem-digitos',
        `abc${CNPJ_ELEGIVEL}`,
      ];

      for (const entrada of invalidos) {
        const res = await http()
          .post(`/api/user/password/redefine/${encodeURIComponent(entrada)}`)
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', nextIp());

        expect(res.status).toBe(400);
        expect(res.body.error).toBe('Documento inválido');
      }

      expect(prisma.user_integrations.findFirst).not.toHaveBeenCalled();
      expect(prisma.users.update).not.toHaveBeenCalled();
      expect(entregarSpy).not.toHaveBeenCalled();
    });

    it('não grava código nem envia e-mail para inexistente, sem e-mail cadastrado e em cooldown', async () => {
      for (const cnpj of [CNPJ_INEXISTENTE, CNPJ_SEM_EMAIL, CNPJ_EM_COOLDOWN]) {
        const res = await http()
          .post(`/api/user/password/redefine/${cnpj}`)
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', nextIp());

        expect(res.status).toBe(200);
        expect(res.body.data.detalhes).toBe(REDEFINE_UNIFORM_MESSAGE);
      }

      expect(prisma.users.update).not.toHaveBeenCalled();
      expect(entregarSpy).not.toHaveBeenCalled();
    });
  });

  describe('R5(a) — Reserva síncrona de cooldown e liberação em falha', () => {
    it('dois POSTs concorrentes/seguidos não invalidam o 1º código nem disparam 2 e-mails', async () => {
      let liberarSmtp!: () => void;
      entregarSpy.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            liberarSmtp = resolve;
          }),
      );

      const [r1, r2] = await Promise.all([
        http()
          .post(`/api/user/password/redefine/${CNPJ_ELEGIVEL}`)
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', nextIp()),
        http()
          .post(`/api/user/password/redefine/${CNPJ_ELEGIVEL}`)
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', nextIp()),
      ]);

      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r1.body).toEqual(r2.body);

      // Apenas o 1º gravou o código e disparou o SMTP; o 2º respeitou a reserva síncrona.
      expect(prisma.users.update).toHaveBeenCalledTimes(1);
      expect(entregarSpy).toHaveBeenCalledTimes(1);

      const logs = logSpy.mock.calls.map((c) => String(c[0]));
      expect(logs.some((l) => l.includes('motivo=codigo_enviado'))).toBe(true);
      expect(logs.some((l) => l.includes('motivo=cooldown'))).toBe(true);

      liberarSmtp();
    });

    it('falha no envio em segundo plano libera a reserva de cooldown e loga sem e-mail, código nem CNPJ', async () => {
      let codigoGerado = '';
      entregarSpy.mockImplementationOnce(
        async (
          to: string,
          _subject: string,
          conteudo: { html?: string; text?: string },
        ) => {
          const match = (conteudo.html ?? '').match(/<strong>(\d{6})<\/strong>/);
          codigoGerado = match?.[1] ?? '';
          throw new Error(
            `550 5.1.1 <${to}> rejeitado ao enviar codigo ${codigoGerado}`,
          );
        },
      );

      const res1 = await http()
        .post(`/api/user/password/redefine/${CNPJ_ELEGIVEL}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp());

      await new Promise((resolve) => setImmediate(resolve));

      expect(res1.status).toBe(200);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const mensagemLog = String(errorSpy.mock.calls[0][0]);
      expect(mensagemLog).toContain('POST /api/user/password/redefine');
      expect(mensagemLog).not.toContain(EMAIL_ELEGIVEL);
      expect(mensagemLog).not.toContain(CNPJ_ELEGIVEL);
      expect(codigoGerado).toMatch(/^\d{6}$/);
      expect(mensagemLog).not.toContain(codigoGerado);

      // Como o envio falhou, a reserva foi liberada e um novo pedido consegue enviar.
      const res2 = await http()
        .post(`/api/user/password/redefine/${CNPJ_ELEGIVEL}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp());

      expect(res2.status).toBe(200);
      expect(entregarSpy).toHaveBeenCalledTimes(2);
    });

    it('falha ao gravar no banco libera a reserva síncrona, cumpre aguardarPiso e retorna 500', async () => {
      prisma.users.update.mockRejectedValueOnce(new Error('db write failed'));

      const inicio = performance.now();
      const res1 = await http()
        .post(`/api/user/password/redefine/${CNPJ_ELEGIVEL}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp());
      const duracao = performance.now() - inicio;

      expect(res1.status).toBe(500);
      expect(res1.body.error).toBe('Erro interno');
      expect(duracao).toBeGreaterThanOrEqual(MIN_REDEFINE_DURATION_MS - 10);
      expect(entregarSpy).not.toHaveBeenCalled();

      // Reserva foi liberada após falha de banco: nova tentativa dispara normalmente.
      const res2 = await http()
        .post(`/api/user/password/redefine/${CNPJ_ELEGIVEL}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp());

      expect(res2.status).toBe(200);
      expect(entregarSpy).toHaveBeenCalledTimes(1);
    });

    it('Parte B: aviso (E2/E3) no escopo "aviso" não bloqueia redefinePassword ("codigo") e vice-versa; falha em redefine preserva reserva de "aviso"', async () => {
      // Simula E2 disparado logo antes no mesmo e-mail (escopo 'aviso').
      const reservaAviso = await mailService.reservarIntervaloCodigo(
        EMAIL_ELEGIVEL,
        'aviso',
      );
      expect(reservaAviso.permitido).toBe(true);

      // Esqueci a senha logo após E2 DEVE enviar o código normalmente (escopo 'codigo').
      const res1 = await http()
        .post(`/api/user/password/redefine/${CNPJ_ELEGIVEL}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp())
        .expect(200);
      expect(res1.body.data.detalhes).toBe(REDEFINE_UNIFORM_MESSAGE);
      expect(entregarSpy).toHaveBeenCalledTimes(1);
      expect(entregarSpy.mock.calls[0][0]).toBe(EMAIL_ELEGIVEL);

      // Liberando 'aviso', o escopo 'codigo' de redefine continua ativo; e vice-versa:
      // agora força falha SMTP no redefine em outro CNPJ com 'aviso' já ativo.
      const reservaAvisoZero = await mailService.reservarIntervaloCodigo(
        EMAIL_ZERO_ESQUERDA,
        'aviso',
      );
      expect(reservaAvisoZero.permitido).toBe(true);

      entregarSpy.mockRejectedValueOnce(new Error('SMTP fail'));
      await http()
        .post(`/api/user/password/redefine/${CNPJ_ZERO_ESQUERDA}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp())
        .expect(200);
      await new Promise((resolve) => setImmediate(resolve));

      // Falha do redefine liberou apenas 'codigo' (permite novo redefine)...
      expect(
        await mailService.estaEmCooldown(EMAIL_ZERO_ESQUERDA, 'codigo'),
      ).toBe(false);
      // ...mas preservou o cooldown de 'aviso'.
      expect(
        await mailService.estaEmCooldown(EMAIL_ZERO_ESQUERDA, 'aviso'),
      ).toBe(true);

      // E um redefine bem-sucedido ('codigo') NÃO bloqueia uma nova reserva em 'aviso' para outro e-mail.
      (mailService as any).ultimoCodigo.clear();
      await http()
        .post(`/api/user/password/redefine/${CNPJ_ELEGIVEL}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp())
        .expect(200);
      expect(await mailService.estaEmCooldown(EMAIL_ELEGIVEL, 'codigo')).toBe(true);
      expect(await mailService.estaEmCooldown(EMAIL_ELEGIVEL, 'aviso')).toBe(false);
      const avisoDepoisDoRedefine = await mailService.reservarIntervaloCodigo(
        EMAIL_ELEGIVEL,
        'aviso',
      );
      expect(avisoDepoisDoRedefine.permitido).toBe(true);
    });
  });

  describe('R5(b) — Equalização de tempo (caminhos normais e caminho de exceção)', () => {
    it('cumpre aguardarPiso também quando a consulta falha com exceção de infraestrutura (500)', async () => {
      prisma.user_integrations.findFirst.mockRejectedValueOnce(
        new Error('connection terminated unexpectedly'),
      );

      const inicio = performance.now();
      const res = await http()
        .post(`/api/user/password/redefine/${CNPJ_INEXISTENTE}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp());
      const duracao = performance.now() - inicio;

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        status: 'exception',
        trace_id: expect.any(String),
        show: false,
        error: 'Erro interno',
      });
      expect(duracao).toBeGreaterThanOrEqual(MIN_REDEFINE_DURATION_MS - 10);
    });

    it(
      'mantém latência comparável entre inexistente, sem e-mail, em cooldown e elegível com DB (15ms) e SMTP lento (400ms)',
      async () => {
        const atrasar = (ms: number) => new Promise((r) => setTimeout(r, ms));
        const pendentesSmtp: NodeJS.Timeout[] = [];
        const service = app.get(UserService);

        prisma.users.update.mockImplementation(async () => {
          await atrasar(15);
          return {};
        });

        entregarSpy.mockImplementation(
          () =>
            new Promise<void>((resolve) => {
              const t = setTimeout(resolve, 400);
              pendentesSmtp.push(t);
            }),
        );

        const cenarios = [
          { chave: 'inexistente', cnpj: CNPJ_INEXISTENTE },
          { chave: 'sem_email', cnpj: CNPJ_SEM_EMAIL },
          { chave: 'cooldown', cnpj: CNPJ_EM_COOLDOWN },
          { chave: 'elegivel', cnpj: CNPJ_ELEGIVEL },
        ] as const;

        const tempos: Record<string, number[]> = {
          inexistente: [],
          sem_email: [],
          cooldown: [],
          elegivel: [],
        };

        const AMOSTRAS = 8;

        // Warmup de 1 chamada.
        await service.redefinePassword(CNPJ_INEXISTENTE);

        for (let i = 0; i < AMOSTRAS; i++) {
          for (const c of cenarios) {
            if (c.chave === 'elegivel') {
              (mailService as any).ultimoCodigo.delete(`codigo:${EMAIL_ELEGIVEL}`);
            }
            const t0 = performance.now();
            const r = await service.redefinePassword(c.cnpj);
            const duracao = performance.now() - t0;

            expect(r).toEqual({
              usuario: Number(c.cnpj),
              detalhes: REDEFINE_UNIFORM_MESSAGE,
            });
            tempos[c.chave].push(duracao);
          }
        }

        pendentesSmtp.forEach(clearTimeout);

        const resumo = Object.fromEntries(
          Object.entries(tempos).map(([k, v]) => [k, estatisticas(v)]),
        );

        const medianas = Object.values(resumo).map((r) => r.mediana);
        const medias = Object.values(resumo).map((r) => r.media);
        const deltaMedianas = Math.max(...medianas) - Math.min(...medianas);
        const deltaMedias = Math.max(...medias) - Math.min(...medias);

        expect(resumo.elegivel.mediana).toBeLessThan(350);
        expect(resumo.elegivel.mediana).toBeGreaterThanOrEqual(
          MIN_REDEFINE_DURATION_MS - 5,
        );
        expect(deltaMedianas).toBeLessThan(25);
        expect(deltaMedias).toBeLessThan(25);
      },
      30_000,
    );
  });

  describe('R4 — Throttle por IP real (ClientIpThrottlerGuard)', () => {
    it('retorna 429 na 4ª tentativa do mesmo IP real (3/60s) sem bloquear outro IP', async () => {
      const ipAtacante = nextIp();
      const ipLegitimo = nextIp();

      for (let i = 1; i <= 3; i++) {
        await http()
          .post(`/api/user/password/redefine/${CNPJ_INEXISTENTE}`)
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ipAtacante)
          .expect(200);
      }

      const bloqueado = await http()
        .post(`/api/user/password/redefine/${CNPJ_INEXISTENTE}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ipAtacante)
        .expect(429);

      expect(bloqueado.body.show).toBe(true);
      expect(bloqueado.body.error).toContain('Muitas tentativas');

      // Outro IP real continua livre no mesmo instante.
      await http()
        .post(`/api/user/password/redefine/${CNPJ_INEXISTENTE}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ipLegitimo)
        .expect(200);
    });
  });

  describe('R2/R3 — PUT /api/user/password/change/:id uniforme e compatível com CNPJ + id legado', () => {
    it('aceita fluxo completo redefine -> change via CNPJ de 14 dígitos e via CNPJ com zero à esquerda (inteiro retornado ao Flutter/loja)', async () => {
      let codigoCapturado = '';
      entregarSpy.mockImplementationOnce(
        async (
          _to: string,
          _subject: string,
          conteudo: { html?: string; text?: string },
        ) => {
          codigoCapturado =
            (conteudo.html ?? '').match(/<strong>(\d{6})<\/strong>/)?.[1] ?? '';
        },
      );

      const resRedefine = await http()
        .post(`/api/user/password/redefine/${CNPJ_ZERO_ESQUERDA}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp())
        .expect(200);

      await new Promise((resolve) => setImmediate(resolve));
      expect(codigoCapturado).toMatch(/^\d{6}$/);

      // App Flutter / loja reenviam `resRedefine.body.data.usuario` (13 dígitos, sem o zero à esquerda).
      const usuarioRetornado = resRedefine.body.data.usuario;
      expect(String(usuarioRetornado)).toHaveLength(13);

      const resChange = await http()
        .put(`/api/user/password/change/${usuarioRetornado}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp())
        .send({ code: codigoCapturado, password: 'NovaSenhaSegura123' })
        .expect(200);

      expect(resChange.body).toEqual({
        status: 'success',
        data: { detalhes: 'Senha redefinida com sucesso' },
      });

      const atualizado = usuariosPorCnpj[CNPJ_ZERO_ESQUERDA]!;
      expect(atualizado.reset_password).toBe(false);
      expect(atualizado.verification_code).toBeNull();
      expect(atualizado.verification_expires_at).toBeNull();
      expect(
        await bcrypt.compare('NovaSenhaSegura123', atualizado.password!),
      ).toBe(true);
    });

    it('aceita CNPJ de 14 dígitos diretamente em PUT /password/change/:id', async () => {
      const res = await http()
        .put(`/api/user/password/change/${CNPJ_ELEGIVEL}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp())
        .send({ code: '654321', password: 'NovaSenhaSegura123' })
        .expect(200);

      expect(res.body.data).toEqual({ detalhes: 'Senha redefinida com sucesso' });
    });

    it('mantém compatibilidade com id numérico interno legado para fluxos abertos antes do deploy', async () => {
      const res = await http()
        .put('/api/user/password/change/201')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp())
        .send({ code: '654321', password: 'NovaSenhaSegura123' })
        .expect(200);

      expect(res.body.data).toEqual({ detalhes: 'Senha redefinida com sucesso' });
    });

    it('devolve o mesmo 400 "Código inválido ou expirado" e executa bcrypt.compare em todos os caminhos de rejeição, sem vazar CNPJ/e-mail/código em log', async () => {
      const compareMock = bcrypt.compare as unknown as jest.Mock;

      const cenariosRejeicao = [
        { id: CNPJ_INEXISTENTE, code: '111111', motivo: 'usuario_inexistente' },
        { id: '999999', code: '111111', motivo: 'usuario_inexistente' },
        { id: '99999999999999999999', code: '111111', motivo: 'usuario_inexistente' },
        { id: CNPJ_SEM_RESET, code: '654321', motivo: 'reset_nao_aberto' },
        { id: CNPJ_SEM_CODIGO, code: '654321', motivo: 'sem_codigo_pendente' },
        { id: CNPJ_EXPIRADO, code: '654321', motivo: 'codigo_expirado' },
        { id: CNPJ_ELEGIVEL, code: '000000', motivo: 'codigo_invalido' },
      ];

      for (const c of cenariosRejeicao) {
        compareMock.mockClear();
        warnSpy.mockClear();

        const res = await http()
          .put(`/api/user/password/change/${c.id}`)
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', nextIp())
          .send({ code: c.code, password: 'NovaSenhaSegura123' });

        expect(res.status).toBe(400);
        expect(res.body.status).toBe('bad_request');
        expect(res.body.show).toBe(true);
        expect(res.body.error).toBe(CHANGE_PASSWORD_INVALID_CODE_MESSAGE);

        // bcrypt.compare deve rodar em 100% dos caminhos (contra hash real ou fixo custo 10).
        expect(compareMock).toHaveBeenCalledTimes(1);
        expect(String(compareMock.mock.calls[0][1])).toMatch(/^\$2[aby]\$10\$/);

        const logs = warnSpy.mock.calls.map((call) => String(call[0])).join('\n');
        expect(logs).toContain(`motivo=${c.motivo}`);
        expect(logs).not.toContain(c.id);
        expect(logs).not.toContain(c.code);
        expect(logs).not.toContain('empresa-ficticia.test');
      }

      expect(prisma.users.update).not.toHaveBeenCalled();
    });
  });
});
