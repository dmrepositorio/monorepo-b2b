import 'reflect-metadata';
import {
  INestApplication,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as nodemailer from 'nodemailer';
import request from 'supertest';
import { UserController } from './user.controller';
import {
  MIN_REGENERATE_DURATION_MS,
  USER_UNIFORM_MESSAGE,
  UserService,
} from './user.service';
import { RegisterScanDetector } from './register-scan-detector.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ContasErpService } from '../erp-gateway/contas-erp.service';
import { ClientesGravacaoService } from '../erp-gateway/clientes-gravacao.service';
import {
  EscopoCooldown,
  MailService,
  ReservaIntervaloCodigo,
} from '../mail/mail.service';
import { SettingsService } from '../settings/settings.service';
import { CustomerService } from '../customer/customer.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PERMISSOES } from '../admin/permissions.catalog';

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(),
}));

/**
 * Resposta uniforme, equalização de latência e reserva síncrona de cooldown
 * em PUT /api/user/regenerate/:cpfCnpj (B2B-20 + B2B-25).
 *
 * Usa apenas CNPJs fictícios gerados matematicamente e mocks de Prisma/Mail para
 * provar que CNPJ existente, inexistente, inelegível e em cooldown retornam o
 * mesmo HTTP 200 e corpo (constante única D1), que dois envios seguidos com SMTP
 * lento caem no cooldown preservando o 1º código, que falha de envio libera o
 * cooldown e que exceções de infraestrutura em conta elegível respeitam o piso.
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
  verification_code?: string | null;
  verification_expires_at?: Date | null;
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

describe('PUT /api/user/regenerate/:cpfCnpj — resposta uniforme e proteções (B2B-20 + B2B-25)', () => {
  let app: INestApplication;
  let errorSpy: jest.SpyInstance;
  let usuariosPorCnpj: Record<string, FakeUser | undefined>;
  let reservasAtivas: Map<string, number>;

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
    reservarIntervaloCodigo: jest.fn(),
    liberarReservaCodigo: jest.fn(),
    sendVerificationCode: jest.fn(),
    sendPasswordCode: jest.fn(),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    const modulo = await Test.createTestingModule({
      controllers: [UserController],
      providers: [
        UserService,
        RegisterScanDetector,
        { provide: PrismaService, useValue: prisma },
        { provide: ContasErpService, useValue: {} },
        { provide: ClientesGravacaoService, useValue: {} },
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
    reservasAtivas = new Map();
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

    mail.reservarIntervaloCodigo.mockImplementation(
      async (
        email: string,
        escopo: EscopoCooldown = 'codigo',
      ): Promise<ReservaIntervaloCodigo> => {
        const chave = `${escopo}:${email.trim().toLowerCase()}`;
        if (
          (escopo === 'codigo' && email.trim().toLowerCase() === EMAIL_COOLDOWN) ||
          reservasAtivas.has(chave)
        ) {
          return { permitido: false, escopo };
        }
        const token = Date.now();
        reservasAtivas.set(chave, token);
        return { permitido: true, token, escopo };
      },
    );

    mail.liberarReservaCodigo.mockImplementation(
      (email: string, token?: number, escopo: EscopoCooldown = 'codigo') => {
        if (token === undefined) return;
        const chave = `${escopo}:${email.trim().toLowerCase()}`;
        if (reservasAtivas.get(chave) === token) {
          reservasAtivas.delete(chave);
        }
      },
    );

    mail.sendVerificationCode.mockResolvedValue(true);
    mail.sendPasswordCode.mockResolvedValue(true);
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  afterAll(async () => {
    await app.close();
  });

  const corpoEsperado = {
    status: 'success',
    data: { detalhes: USER_UNIFORM_MESSAGE },
  };

  it('retorna exatamente a constante única D1 (HTTP 200) para CNPJ inexistente, existente, inelegível, em cooldown e sem dígitos', async () => {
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
      expect(serializado).not.toContain('@');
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
    expect(mail.reservarIntervaloCodigo).not.toHaveBeenCalled();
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
    expect(mail.reservarIntervaloCodigo).not.toHaveBeenCalled();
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
    expect(mail.reservarIntervaloCodigo).toHaveBeenCalledWith(EMAIL_COOLDOWN, 'codigo');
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

    const [emailEnviado, codigoEnviado, duracao, opcoes] =
      mail.sendVerificationCode.mock.calls[0];
    expect(emailEnviado).toBe(EMAIL_PENDENTE);
    expect(codigoEnviado).toMatch(/^\d{6}$/);
    expect(duracao).toBe('1 hora');
    expect(opcoes).toEqual({
      reserva: expect.objectContaining({ permitido: true, escopo: 'codigo' }),
    });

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

    const [emailEnviado, codigoEnviado, duracao, opcoes] =
      mail.sendPasswordCode.mock.calls[0];
    expect(emailEnviado).toBe(EMAIL_RESET);
    expect(codigoEnviado).toMatch(/^\d{6}$/);
    expect(duracao).toBe('15 minutos');
    expect(opcoes).toEqual({
      reserva: expect.objectContaining({ permitido: true, escopo: 'codigo' }),
    });

    const updateArgs = prisma.users.update.mock.calls[0][0];
    expect(updateArgs.where).toEqual({ id: 102n });
    expect(await bcrypt.compare(codigoEnviado, updateArgs.data.verification_code)).toBe(
      true,
    );
    const expMs = updateArgs.data.verification_expires_at.getTime() - antes;
    expect(expMs).toBeGreaterThanOrEqual(14 * 60_000);
    expect(expMs).toBeLessThanOrEqual(16 * 60_000);
  });

  it('falha no envio assíncrono de e-mail libera o cooldown, não derruba a resposta 200 e loga sem vazar e-mail nem código', async () => {
    mail.sendVerificationCode.mockRejectedValueOnce(new Error('SMTP indisponível'));

    const res = await request(app.getHttpServer())
      .put(`/api/user/regenerate/${CNPJ_PENDENTE}`)
      .set('X-API-KEY', API_KEY);

    // Deixa a microtask de rejeição assíncrona executar o catch.
    await new Promise((resolve) => setImmediate(resolve));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(corpoEsperado);
    expect(mail.liberarReservaCodigo).toHaveBeenCalledTimes(1);
    expect(reservasAtivas.has(`codigo:${EMAIL_PENDENTE}`)).toBe(false);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const mensagemLog = String(errorSpy.mock.calls[0][0]);
    expect(mensagemLog).toContain('SMTP indisponível');
    expect(mensagemLog).not.toContain(EMAIL_PENDENTE);
    const [, codigoEnviado] = mail.sendVerificationCode.mock.calls[0];
    expect(mensagemLog).not.toContain(codigoEnviado);
  });

  it('erro inesperado de infraestrutura (500) não é silenciado e libera reserva se ocorrer em users.update', async () => {
    prisma.users.update.mockRejectedValueOnce(
      new Error('connection terminated unexpectedly'),
    );

    const res = await request(app.getHttpServer())
      .put(`/api/user/regenerate/${CNPJ_PENDENTE}`)
      .set('X-API-KEY', API_KEY);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      status: 'exception',
      trace_id: expect.any(String),
      show: false,
      error: 'Erro interno',
    });
    expect(mail.liberarReservaCodigo).toHaveBeenCalledTimes(1);
    expect(reservasAtivas.has(`codigo:${EMAIL_PENDENTE}`)).toBe(false);
  });

  describe('D9a (B2B-25) com MailService real: reserva síncrona de cooldown e liberação em falha', () => {
    let appRealMail: INestApplication;
    let sendMailMock: jest.Mock;
    let settingsMock: {
      bloqueioEmail: jest.Mock;
      ordemSmtp: jest.Mock;
      credenciaisSmtp: jest.Mock;
    };
    let userState: FakeUser;
    let prismaReal: any;

    beforeEach(async () => {
      sendMailMock = jest.fn();
      (nodemailer.createTransport as jest.Mock).mockReturnValue({
        sendMail: sendMailMock,
      });

      settingsMock = {
        bloqueioEmail: jest.fn().mockResolvedValue({ ativo: true, minutos: 10 }),
        ordemSmtp: jest.fn().mockResolvedValue({ primeiro: 'principal' }),
        credenciaisSmtp: jest.fn(async (servidor: string) => ({
          host: servidor === 'principal' ? 'smtp.principal.test' : '',
          porta: 465,
          usuario: 'noreply@social.test',
          senha: 'secret',
          remetente_nome: 'Social Distribuidora',
          remetente_email: 'noreply@social.test',
        })),
      };

      userState = {
        id: 201n,
        email: EMAIL_PENDENTE,
        documento: CNPJ_PENDENTE,
        password: 'hash',
        email_verified_at: null,
        reset_password: false,
        verification_code: null,
        verification_expires_at: null,
      };

      prismaReal = {
        user_integrations: {
          findFirst: jest.fn(async ({ where }: any) => {
            if (where?.users?.documento === CNPJ_PENDENTE) {
              return { users: userState };
            }
            return null;
          }),
        },
        users: {
          update: jest.fn(async ({ data }: any) => {
            userState = { ...userState, ...data };
            return userState;
          }),
        },
      };

      const moduloReal = await Test.createTestingModule({
        controllers: [UserController],
        providers: [
          UserService,
          MailService,
          RegisterScanDetector,
          { provide: SettingsService, useValue: settingsMock },
          { provide: PrismaService, useValue: prismaReal },
          { provide: ContasErpService, useValue: {} },
          { provide: ClientesGravacaoService, useValue: {} },
          { provide: CustomerService, useValue: {} },
          { provide: APP_GUARD, useClass: ApiKeyGuard },
        ],
      }).compile();

      appRealMail = moduloReal.createNestApplication({ logger: false });
      appRealMail.setGlobalPrefix('api');
      appRealMail.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          transform: true,
          forbidNonWhitelisted: true,
        }),
      );
      appRealMail.useGlobalInterceptors(new ResponseWrapInterceptor());
      appRealMail.useGlobalFilters(new HttpExceptionFilter());
      await appRealMail.init();
    });

    afterEach(async () => {
      await appRealMail.close();
    });

    it('dois PUT /api/user/regenerate/:cpfCnpj seguidos com SMTP lento: o 2º cai no cooldown e o código do 1º e-mail continua válido', async () => {
      let resolverSmtp1: (() => void) | undefined;
      sendMailMock.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            resolverSmtp1 = () => resolve();
          }),
      );

      // 1ª chamada: grava 1º OTP, reserva cooldown sincronamente e inicia SMTP lento (ainda pendente).
      const res1 = await request(appRealMail.getHttpServer())
        .put(`/api/user/regenerate/${CNPJ_PENDENTE}`)
        .set('X-API-KEY', API_KEY)
        .expect(200);
      expect(res1.body).toEqual(corpoEsperado);

      const hashPrimeiroCodigo = userState.verification_code;
      expect(hashPrimeiroCodigo).toBeTruthy();

      // Aguarda apenas o início do sendMail (ainda sem resolver).
      await new Promise((r) => setImmediate(r));
      expect(sendMailMock).toHaveBeenCalledTimes(1);
      const htmlPrimeiroEmail = String(sendMailMock.mock.calls[0][0].html);
      const matchCodigo1 = htmlPrimeiroEmail.match(/<strong>(\d{6})<\/strong>/);
      expect(matchCodigo1).not.toBeNull();
      const codigo1 = matchCodigo1![1];

      // 2ª chamada seguida enquanto SMTP da 1ª ainda está pendente -> cai no cooldown!
      const res2 = await request(appRealMail.getHttpServer())
        .put(`/api/user/regenerate/${CNPJ_PENDENTE}`)
        .set('X-API-KEY', API_KEY)
        .expect(200);
      expect(res2.body).toEqual(corpoEsperado);

      // Não sobrescreveu o código nem disparou um 2º e-mail.
      expect(prismaReal.users.update).toHaveBeenCalledTimes(1);
      expect(sendMailMock).toHaveBeenCalledTimes(1);
      expect(userState.verification_code).toBe(hashPrimeiroCodigo);

      // Conclui o SMTP do 1º envio e valida que o 1º código funciona em PUT /api/user/verify!
      resolverSmtp1?.();
      await new Promise((r) => setImmediate(r));

      await request(appRealMail.getHttpServer())
        .put('/api/user/verify')
        .set('X-API-KEY', API_KEY)
        .send({ cgc_cpf: CNPJ_PENDENTE, code: codigo1 })
        .expect(200);

      expect(userState.email_verified_at).toBeInstanceOf(Date);
    });

    it('falha no envio SMTP libera o cooldown e permite reenvio subsequente imediato', async () => {
      sendMailMock
        .mockRejectedValueOnce(new Error(`550 Erro SMTP para ${EMAIL_PENDENTE}`))
        .mockResolvedValueOnce({ messageId: 'ok-2' });

      // 1ª tentativa: SMTP falha em segundo plano e libera a reserva.
      await request(appRealMail.getHttpServer())
        .put(`/api/user/regenerate/${CNPJ_PENDENTE}`)
        .set('X-API-KEY', API_KEY)
        .expect(200);

      // Aguarda o envio falho completar em segundo plano.
      await new Promise((r) => setTimeout(r, 20));
      expect(sendMailMock).toHaveBeenCalledTimes(1);

      // Log de falha do MailService não pode conter o e-mail nem o código.
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const logFalha = String(errorSpy.mock.calls[0][0]);
      expect(logFalha).not.toContain(EMAIL_PENDENTE);
      expect(logFalha).not.toContain('@');

      // 2ª tentativa imediata: cooldown foi liberado -> reenvia com sucesso.
      await request(appRealMail.getHttpServer())
        .put(`/api/user/regenerate/${CNPJ_PENDENTE}`)
        .set('X-API-KEY', API_KEY)
        .expect(200);

      await new Promise((r) => setTimeout(r, 20));
      expect(prismaReal.users.update).toHaveBeenCalledTimes(2);
      expect(sendMailMock).toHaveBeenCalledTimes(2);
    });

    it(
      'D9b (B2B-25): erro de infraestrutura em settings.bloqueioEmail ou users.update para conta elegível respeita o piso (< 50 ms de diferença vs CNPJ inexistente) e retorna 500 sem log de e-mail/código',
      async () => {
        const tempos = {
          inexistente_200: [] as number[],
          erro_bloqueio_email_500: [] as number[],
          erro_users_update_500: [] as number[],
        };

        const AMOSTRAS = 8;

        // Warmup
        await request(appRealMail.getHttpServer())
          .put(`/api/user/regenerate/${CNPJ_INEXISTENTE}`)
          .set('X-API-KEY', API_KEY)
          .expect(200);

        for (let i = 0; i < AMOSTRAS; i++) {
          // 1. CNPJ inexistente (200)
          const t0 = performance.now();
          await request(appRealMail.getHttpServer())
            .put(`/api/user/regenerate/${CNPJ_INEXISTENTE}`)
            .set('X-API-KEY', API_KEY)
            .expect(200);
          tempos.inexistente_200.push(performance.now() - t0);

          // 2. Conta elegível com falha em settings.bloqueioEmail (500)
          settingsMock.bloqueioEmail.mockRejectedValueOnce(
            new Error('Postgres indisponível em settings'),
          );
          const t1 = performance.now();
          const resBloqueio = await request(appRealMail.getHttpServer())
            .put(`/api/user/regenerate/${CNPJ_PENDENTE}`)
            .set('X-API-KEY', API_KEY)
            .expect(500);
          tempos.erro_bloqueio_email_500.push(performance.now() - t1);
          expect(resBloqueio.body.error).toBe('Erro interno');

          // 3. Conta elegível com falha em users.update (500)
          prismaReal.users.update.mockRejectedValueOnce(
            new Error('Postgres indisponível em users.update'),
          );
          const t2 = performance.now();
          const resUpdate = await request(appRealMail.getHttpServer())
            .put(`/api/user/regenerate/${CNPJ_PENDENTE}`)
            .set('X-API-KEY', API_KEY)
            .expect(500);
          tempos.erro_users_update_500.push(performance.now() - t2);
          expect(resUpdate.body.error).toBe('Erro interno');
        }

        const resumo = Object.fromEntries(
          Object.entries(tempos).map(([k, v]) => [k, estatisticas(v)]),
        );

        // Todos os caminhos (inclusive 500) respeitam o piso mínimo.
        expect(resumo.erro_bloqueio_email_500.mediana).toBeGreaterThanOrEqual(
          MIN_REGENERATE_DURATION_MS - 5,
        );
        expect(resumo.erro_users_update_500.mediana).toBeGreaterThanOrEqual(
          MIN_REGENERATE_DURATION_MS - 5,
        );

        // Diferença < 50 ms contra CNPJ inexistente.
        const deltaBloqueioMediana = Math.abs(
          resumo.erro_bloqueio_email_500.mediana - resumo.inexistente_200.mediana,
        );
        const deltaUpdateMediana = Math.abs(
          resumo.erro_users_update_500.mediana - resumo.inexistente_200.mediana,
        );
        const deltaBloqueioMedia = Math.abs(
          resumo.erro_bloqueio_email_500.media - resumo.inexistente_200.media,
        );
        const deltaUpdateMedia = Math.abs(
          resumo.erro_users_update_500.media - resumo.inexistente_200.media,
        );

        expect(deltaBloqueioMediana).toBeLessThan(50);
        expect(deltaUpdateMediana).toBeLessThan(50);
        expect(deltaBloqueioMedia).toBeLessThan(50);
        expect(deltaUpdateMedia).toBeLessThan(50);

        // Nenhum log de erro vazou e-mail ou código.
        for (const call of errorSpy.mock.calls) {
          const texto = call.map(String).join(' ');
          expect(texto).not.toContain(EMAIL_PENDENTE);
          expect(texto).not.toMatch(/\b\d{6}\b/);
        }
      },
      30_000,
    );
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

  describe('equalização de tempo de resposta em amostra repetida (caminho 200)', () => {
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
          new Promise<boolean>((resolve) => {
            const t = setTimeout(() => resolve(true), 400);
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
          reservasAtivas.clear();
          for (const c of cenarios) {
            const t0 = performance.now();
            const msg = await service.regenerateCode(c.cnpj);
            const duracao = performance.now() - t0;

            expect(msg).toBe(USER_UNIFORM_MESSAGE);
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
