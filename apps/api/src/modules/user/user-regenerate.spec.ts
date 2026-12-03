import 'reflect-metadata';
import {
  HttpException,
  HttpStatus,
  INestApplication,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { UserController } from './user.controller';
import {
  MIN_REGENERATE_DURATION_MS,
  REGENERATE_UNIFORM_MESSAGE,
  UserService,
} from './user.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { MailService } from '../mail/mail.service';
import { CustomerService } from '../customer/customer.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PERMISSOES } from '../admin/permissions.catalog';

/**
 * Resposta uniforme e equalização de latência em PUT /api/user/regenerate/:cpfCnpj (B2B-20).
 *
 * Usa apenas CNPJs fictícios gerados matematicamente e mocks de Prisma/Mail para
 * provar que CNPJ existente, inexistente, inelegível e em cooldown retornam o
 * mesmo HTTP 200 e corpo, sem gerar/enviar OTP fora dos casos válidos e sem
 * bloquear a resposta HTTP no envio SMTP.
 */

const API_KEY = 'chave-de-teste-b2b-20';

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
const CNPJ_PENDENTE = cnpjFicticio('22333444');
const CNPJ_RESET_SENHA = cnpjFicticio('33444555');
const CNPJ_JA_VERIFICADO = cnpjFicticio('44555666');
const CNPJ_EM_COOLDOWN = cnpjFicticio('55666777');
const CNPJ_SEM_EMAIL = cnpjFicticio('66777888');

const EMAIL_PENDENTE = 'pendente@empresa-ficticia.test';
const EMAIL_RESET = 'reset@empresa-ficticia.test';
const EMAIL_VERIFICADO = 'verificado@empresa-ficticia.test';
const EMAIL_COOLDOWN = 'cooldown@empresa-ficticia.test';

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
};

type MockSessaoUser = {
  token: string;
  sid: string;
  userId: number;
  role: 'empresa' | 'vendedor';
  codvend: number | null;
  codempDados: number | null;
  codparc?: number | null;
};

const SESSOES_VALIDAS: Record<'empresa' | 'vendedor', MockSessaoUser> = {
  empresa: {
    token: 'tok-empresa-valido',
    sid: 'sid-empresa-1',
    userId: 10,
    role: 'empresa',
    codvend: 201,
    codempDados: 1,
    codparc: 5001,
  },
  vendedor: {
    token: 'tok-vendedor-valido',
    sid: 'sid-vendedor-1',
    userId: 20,
    role: 'vendedor',
    codvend: 414,
    codempDados: 4,
  },
};

describe('PUT /api/user/regenerate/:cpfCnpj — resposta uniforme (B2B-20)', () => {
  let app: INestApplication;
  let errorSpy: jest.SpyInstance;
  let usuariosPorCnpj: Record<string, FakeUser | undefined>;

  const porToken = new Map(
    Object.values(SESSOES_VALIDAS).map((u) => [u.token, u]),
  );
  const porId = new Map(
    Object.values(SESSOES_VALIDAS).map((u) => [u.userId, u]),
  );

  const tokens = {
    renovar: jest.fn(),
  };

  const prisma = {
    user_integrations: {
      findFirst: jest.fn(),
    },
    users: {
      update: jest.fn(),
      findUnique: jest.fn(),
    },
  };

  const mail = {
    exigirIntervaloCodigo: jest.fn(),
    sendVerificationCode: jest.fn(),
    sendPasswordCode: jest.fn(),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    const modulo = await Test.createTestingModule({
      controllers: [UserController],
      providers: [
        UserService,
        { provide: PrismaService, useValue: prisma },
        { provide: SankhyaRepository, useValue: {} },
        { provide: MailService, useValue: mail },
        { provide: CustomerService, useValue: {} },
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

  beforeEach(() => {
    jest.clearAllMocks();
    errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    usuariosPorCnpj = {
      [CNPJ_PENDENTE]: {
        id: 101n,
        email: EMAIL_PENDENTE,
        documento: CNPJ_PENDENTE,
        password: 'hash',
        email_verified_at: null,
        reset_password: false,
      },
      [CNPJ_RESET_SENHA]: {
        id: 102n,
        email: EMAIL_RESET,
        documento: CNPJ_RESET_SENHA,
        password: 'hash',
        email_verified_at: new Date('2026-01-01T00:00:00Z'),
        reset_password: true,
      },
      [CNPJ_JA_VERIFICADO]: {
        id: 103n,
        email: EMAIL_VERIFICADO,
        documento: CNPJ_JA_VERIFICADO,
        password: 'hash',
        email_verified_at: new Date('2026-01-01T00:00:00Z'),
        reset_password: false,
      },
      [CNPJ_EM_COOLDOWN]: {
        id: 104n,
        email: EMAIL_COOLDOWN,
        documento: CNPJ_EM_COOLDOWN,
        password: 'hash',
        email_verified_at: null,
        reset_password: false,
      },
      [CNPJ_SEM_EMAIL]: {
        id: 105n,
        email: '   ',
        documento: CNPJ_SEM_EMAIL,
        password: 'hash',
        email_verified_at: null,
        reset_password: false,
      },
    };

    prisma.user_integrations.findFirst.mockImplementation(async ({ where }: any) => {
      const doc = where?.users?.documento;
      const user = doc ? usuariosPorCnpj[doc] : undefined;
      return user ? { users: user } : null;
    });

    prisma.users.update.mockResolvedValue({});

    tokens.renovar.mockImplementation(async (token: string) => {
      const u = porToken.get(token);
      if (!u) return null;
      return {
        sid: u.sid,
        userId: u.userId,
        codvend: u.codvend,
        codemp: u.codempDados,
      };
    });

    prisma.users.findUnique.mockImplementation(
      async ({ where }: { where: { id: number | bigint } }) => {
        const u = porId.get(Number(where.id));
        if (!u) return null;
        return {
          id: BigInt(u.userId),
          name: u.role === 'empresa' ? 'Empresa Fictícia' : 'Vendedor Fictício',
          email: `${u.role}@empresa-ficticia.test`,
          role: u.role,
          released: true,
          permissions: [{ permission: PERMISSOES.CATALOGO_VER }],
          user_integrations:
            u.role === 'vendedor'
              ? [
                  {
                    type: 'vendor',
                    seller_code: u.codvend,
                    erp_sync_id: String(u.userId),
                    meta: null,
                  },
                ]
              : [
                  {
                    type: 'company',
                    seller_code: u.codvend,
                    erp_sync_id: String(u.codparc),
                    meta: null,
                  },
                ],
        };
      },
    );

    mail.exigirIntervaloCodigo.mockImplementation(async (email: string) => {
      if (email === EMAIL_COOLDOWN) {
        throw new HttpException(
          'Já enviamos um código para este e-mail.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    });

    mail.sendVerificationCode.mockResolvedValue(undefined);
    mail.sendPasswordCode.mockResolvedValue(undefined);
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  afterAll(async () => {
    await app.close();
  });

  const corpoEsperado = {
    status: 'success',
    data: { detalhes: REGENERATE_UNIFORM_MESSAGE },
  };

  it('retorna exatamente o mesmo HTTP 200 e corpo para CNPJ inexistente, existente, inelegível, em cooldown e sem dígitos', async () => {
    const entradas = [
      CNPJ_INEXISTENTE,
      CNPJ_PENDENTE,
      CNPJ_RESET_SENHA,
      CNPJ_JA_VERIFICADO,
      CNPJ_EM_COOLDOWN,
      CNPJ_SEM_EMAIL,
      'sem-digitos',
    ];

    const respostas = [];
    for (const entrada of entradas) {
      const res = await request(app.getHttpServer())
        .put(`/api/user/regenerate/${entrada}`)
        .set('X-API-KEY', API_KEY);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(corpoEsperado);

      const serializado = JSON.stringify(res.body);
      expect(serializado).not.toContain('Usuário não encontrado');
      expect(serializado).not.toContain('Não é permitido');
      expect(serializado).not.toContain('empresa-ficticia.test');
      respostas.push({ status: res.status, body: res.body });
    }

    for (const r of respostas) {
      expect(r).toEqual(respostas[0]);
    }
  });

  it('para CNPJ inexistente não gera/persiste OTP nem envia e-mail', async () => {
    const res = await request(app.getHttpServer())
      .put(`/api/user/regenerate/${CNPJ_INEXISTENTE}`)
      .set('X-API-KEY', API_KEY);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(corpoEsperado);
    expect(mail.exigirIntervaloCodigo).not.toHaveBeenCalled();
    expect(prisma.users.update).not.toHaveBeenCalled();
    expect(mail.sendVerificationCode).not.toHaveBeenCalled();
    expect(mail.sendPasswordCode).not.toHaveBeenCalled();
  });

  it('para CNPJ já verificado fora de redefinição de senha não grava código nem envia e-mail', async () => {
    const res = await request(app.getHttpServer())
      .put(`/api/user/regenerate/${CNPJ_JA_VERIFICADO}`)
      .set('X-API-KEY', API_KEY);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(corpoEsperado);
    expect(mail.exigirIntervaloCodigo).not.toHaveBeenCalled();
    expect(prisma.users.update).not.toHaveBeenCalled();
    expect(mail.sendVerificationCode).not.toHaveBeenCalled();
    expect(mail.sendPasswordCode).not.toHaveBeenCalled();
  });

  it('preserva o cooldown de e-mail (429 interno) sem virar oráculo e sem sobrescrever código', async () => {
    const res = await request(app.getHttpServer())
      .put(`/api/user/regenerate/${CNPJ_EM_COOLDOWN}`)
      .set('X-API-KEY', API_KEY);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(corpoEsperado);
    expect(mail.exigirIntervaloCodigo).toHaveBeenCalledWith(EMAIL_COOLDOWN);
    expect(prisma.users.update).not.toHaveBeenCalled();
    expect(mail.sendVerificationCode).not.toHaveBeenCalled();
    expect(mail.sendPasswordCode).not.toHaveBeenCalled();
  });

  it('para CNPJ pendente de verificação grava hash bcrypt do OTP (60 min) e dispara sendVerificationCode', async () => {
    const antes = Date.now();
    const res = await request(app.getHttpServer())
      .put(`/api/user/regenerate/${encodeURIComponent(formatarCnpj(CNPJ_PENDENTE))}`)
      .set('X-API-KEY', API_KEY);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(corpoEsperado);
    expect(prisma.users.update).toHaveBeenCalledTimes(1);
    expect(mail.sendVerificationCode).toHaveBeenCalledTimes(1);
    expect(mail.sendPasswordCode).not.toHaveBeenCalled();

    const [emailEnviado, codigoEnviado, duracao] =
      mail.sendVerificationCode.mock.calls[0];
    expect(emailEnviado).toBe(EMAIL_PENDENTE);
    expect(codigoEnviado).toMatch(/^\d{6}$/);
    expect(duracao).toBe('1 hora');

    const updateArgs = prisma.users.update.mock.calls[0][0];
    expect(updateArgs.where).toEqual({ id: 101n });
    expect(await bcrypt.compare(codigoEnviado, updateArgs.data.verification_code)).toBe(
      true,
    );
    const expMs = updateArgs.data.verification_expires_at.getTime() - antes;
    expect(expMs).toBeGreaterThanOrEqual(59 * 60_000);
    expect(expMs).toBeLessThanOrEqual(61 * 60_000);
  });

  it('para CNPJ em redefinição de senha grava hash bcrypt do OTP (15 min) e dispara sendPasswordCode', async () => {
    const antes = Date.now();
    const res = await request(app.getHttpServer())
      .put(`/api/user/regenerate/${CNPJ_RESET_SENHA}`)
      .set('X-API-KEY', API_KEY);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(corpoEsperado);
    expect(prisma.users.update).toHaveBeenCalledTimes(1);
    expect(mail.sendPasswordCode).toHaveBeenCalledTimes(1);
    expect(mail.sendVerificationCode).not.toHaveBeenCalled();

    const [emailEnviado, codigoEnviado, duracao] = mail.sendPasswordCode.mock.calls[0];
    expect(emailEnviado).toBe(EMAIL_RESET);
    expect(codigoEnviado).toMatch(/^\d{6}$/);
    expect(duracao).toBe('15 minutos');

    const updateArgs = prisma.users.update.mock.calls[0][0];
    expect(updateArgs.where).toEqual({ id: 102n });
    expect(await bcrypt.compare(codigoEnviado, updateArgs.data.verification_code)).toBe(
      true,
    );
    const expMs = updateArgs.data.verification_expires_at.getTime() - antes;
    expect(expMs).toBeGreaterThanOrEqual(14 * 60_000);
    expect(expMs).toBeLessThanOrEqual(16 * 60_000);
  });

  it('falha no envio assíncrono de e-mail não derruba a resposta 200 e loga sem vazar e-mail nem código', async () => {
    mail.sendVerificationCode.mockRejectedValueOnce(new Error('SMTP indisponível'));

    const res = await request(app.getHttpServer())
      .put(`/api/user/regenerate/${CNPJ_PENDENTE}`)
      .set('X-API-KEY', API_KEY);

    // Deixa a microtask de rejeição assíncrona executar o .catch.
    await new Promise((resolve) => setImmediate(resolve));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(corpoEsperado);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const mensagemLog = String(errorSpy.mock.calls[0][0]);
    expect(mensagemLog).toContain('SMTP indisponível');
    expect(mensagemLog).not.toContain(EMAIL_PENDENTE);
    const [, codigoEnviado] = mail.sendVerificationCode.mock.calls[0];
    expect(mensagemLog).not.toContain(codigoEnviado);
  });

  it('erro inesperado de infraestrutura (500) não é silenciado', async () => {
    prisma.user_integrations.findFirst.mockRejectedValueOnce(
      new Error('connection terminated unexpectedly'),
    );

    const res = await request(app.getHttpServer())
      .put(`/api/user/regenerate/${CNPJ_INEXISTENTE}`)
      .set('X-API-KEY', API_KEY);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      status: 'exception',
      trace_id: expect.any(String),
      show: false,
      error: 'Erro interno',
    });
  });

  describe('GET /api/user/exists/:cpfCnpj exige login (decisão do Gilliard, 02/12)', () => {
    it('sem Authorization retorna 401 antes de chamar userService.exists', async () => {
      const existsSpy = jest.spyOn(app.get(UserService), 'exists');
      try {
        const res = await request(app.getHttpServer())
          .get(`/api/user/exists/${CNPJ_JA_VERIFICADO}`)
          .set('X-API-KEY', API_KEY);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          status: 'unauthorized',
          trace_id: expect.any(String),
          show: false,
          error: 'Faça login para continuar.',
        });
        expect(existsSpy).not.toHaveBeenCalled();
        expect(prisma.user_integrations.findFirst).not.toHaveBeenCalled();
      } finally {
        existsSpy.mockRestore();
      }
    });

    it('com Bearer inválido ou vencido retorna 401 antes de chamar userService.exists', async () => {
      const existsSpy = jest.spyOn(app.get(UserService), 'exists');
      try {
        for (const token of ['token-invalido', 'token-vencido']) {
          const res = await request(app.getHttpServer())
            .get(`/api/user/exists/${CNPJ_JA_VERIFICADO}`)
            .set('X-API-KEY', API_KEY)
            .set('Authorization', `Bearer ${token}`);

          expect(res.status).toBe(401);
          expect(res.body).toEqual({
            status: 'unauthorized',
            trace_id: expect.any(String),
            show: false,
            error: 'Sessão expirada. Faça login de novo.',
          });
        }
        expect(existsSpy).not.toHaveBeenCalled();
        expect(prisma.user_integrations.findFirst).not.toHaveBeenCalled();
      } finally {
        existsSpy.mockRestore();
      }
    });

    it.each([
      ['empresa', SESSOES_VALIDAS.empresa.token],
      ['vendedor', SESSOES_VALIDAS.vendedor.token],
    ])(
      'com sessão válida de %s mantém 200 para conta existente e 404 para inexistente',
      async (_perfil, token) => {
        const existente = await request(app.getHttpServer())
          .get(`/api/user/exists/${CNPJ_JA_VERIFICADO}`)
          .set('X-API-KEY', API_KEY)
          .set('Authorization', `Bearer ${token}`);
        expect(existente.status).toBe(200);
        expect(existente.body).toEqual({
          status: 'success',
          data: { detalhes: 'Usuário já cadastrado. Faça login para acessar o APP' },
        });

        const inexistente = await request(app.getHttpServer())
          .get(`/api/user/exists/${CNPJ_INEXISTENTE}`)
          .set('X-API-KEY', API_KEY)
          .set('Authorization', `Bearer ${token}`);
        expect(inexistente.status).toBe(404);
        expect(inexistente.body).toEqual({
          status: 'not_found',
          trace_id: expect.any(String),
          show: true,
          error: 'Usuário não encontrado',
        });
      },
    );

    it('POST /api/user segue acessível sem token', async () => {
      const registerSpy = jest
        .spyOn(app.get(UserService), 'register')
        .mockResolvedValueOnce('Código de verificação enviado');
      try {
        const res = await request(app.getHttpServer())
          .post('/api/user')
          .set('X-API-KEY', API_KEY)
          .send({ cgc_cpf: CNPJ_INEXISTENTE, password: 'SenhaFicticia123' });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
          status: 'success',
          data: { detalhes: 'Código de verificação enviado' },
        });
        expect(registerSpy).toHaveBeenCalledTimes(1);
      } finally {
        registerSpy.mockRestore();
      }
    });
  });

  describe('equalização de tempo de resposta em amostra repetida', () => {
    it(
      'mantém latência comparável entre CNPJ existente e inexistente mesmo com DB (15ms) e SMTP lento (400ms)',
      async () => {
        const atrasar = (ms: number) => new Promise((r) => setTimeout(r, ms));
        const pendentesSmtp: NodeJS.Timeout[] = [];
        const service = app.get(UserService);

        prisma.users.update.mockImplementation(async () => {
          await atrasar(15);
          return {};
        });

        const simularSmtpLento = () =>
          new Promise<void>((resolve) => {
            const t = setTimeout(resolve, 400);
            pendentesSmtp.push(t);
          });

        mail.sendVerificationCode.mockImplementation(simularSmtpLento);
        mail.sendPasswordCode.mockImplementation(simularSmtpLento);

        const cenarios = [
          { chave: 'inexistente', cnpj: CNPJ_INEXISTENTE },
          { chave: 'verificado_sem_reset', cnpj: CNPJ_JA_VERIFICADO },
          { chave: 'pendente_verificacao', cnpj: CNPJ_PENDENTE },
          { chave: 'redefinicao_senha', cnpj: CNPJ_RESET_SENHA },
        ] as const;

        const tempos: Record<string, number[]> = {
          inexistente: [],
          verificado_sem_reset: [],
          pendente_verificacao: [],
          redefinicao_senha: [],
        };

        const AMOSTRAS = 10;

        // Warmup de 1 chamada para estabilizar JIT/bcrypt antes da medição.
        await service.regenerateCode(CNPJ_INEXISTENTE);

        // Executa amostras intercaladas para evitar viés temporal de CPU.
        for (let i = 0; i < AMOSTRAS; i++) {
          for (const c of cenarios) {
            const t0 = performance.now();
            const msg = await service.regenerateCode(c.cnpj);
            const duracao = performance.now() - t0;

            expect(msg).toBe(REGENERATE_UNIFORM_MESSAGE);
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

        // Envio SMTP lento (400ms) não bloqueia o retorno HTTP.
        expect(resumo.pendente_verificacao.mediana).toBeLessThan(350);
        expect(resumo.redefinicao_senha.mediana).toBeLessThan(350);
        expect(resumo.pendente_verificacao.mediana).toBeGreaterThanOrEqual(
          MIN_REGENERATE_DURATION_MS - 5,
        );

        // Medianas e médias permanecem coladas entre os 4 cenários.
        expect(deltaMedianas).toBeLessThan(25);
        expect(deltaMedias).toBeLessThan(25);
      },
      30_000,
    );
  });
});
