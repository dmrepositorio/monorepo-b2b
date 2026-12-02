import 'reflect-metadata';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  INestApplication,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { isCnpj } from '../../common/utils/documento.util';
import { PrismaService } from '../../prisma/prisma.service';
import { CustomerService } from '../customer/customer.service';
import { MailService } from '../mail/mail.service';
import { SankhyaRepository, Parceiro } from '../sankhya/sankhya.repository';
import { UserController } from './user.controller';
import {
  MIN_REGISTER_DURATION_MS,
  REGISTER_UNIFORM_MESSAGE,
  UserService,
} from './user.service';
import {
  RegisterScanDetector,
  resolverIpCliente,
} from './register-scan-detector.service';

/**
 * Gera um CNPJ fictício matematicamente válido (DVs corretos) a partir de uma
 * raiz de 8 dígitos + filial de 4 dígitos. Nunca usa CNPJs de clientes reais.
 */
function cnpjFicticio(raiz8: string, filial4 = '0001'): string {
  const base = `${raiz8.padStart(8, '0').slice(0, 8)}${filial4}`;
  const digits = base.split('').map(Number);
  const pesos = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  let soma = 0;
  for (let i = 0; i < 12; i++) soma += digits[i] * pesos[i + 1];
  const resto1 = soma % 11;
  const dv1 = resto1 < 2 ? 0 : 11 - resto1;
  digits.push(dv1);

  soma = 0;
  for (let i = 0; i < 13; i++) soma += digits[i] * pesos[i];
  const resto2 = soma % 11;
  const dv2 = resto2 < 2 ? 0 : 11 - resto2;
  digits.push(dv2);

  const cnpj = digits.join('');
  if (!isCnpj(cnpj)) throw new Error(`CNPJ fictício inválido: ${cnpj}`);
  return cnpj;
}

const API_KEY = 'chave-teste-b2b16';
const SENHA_TESTE = 'SenhaForte123';

// CNPJs e CPFs estritamente fictícios.
const CNPJ_INEXISTENTE = cnpjFicticio('10000001');
const CNPJ_SEM_EMAIL = cnpjFicticio('10000002');
const CNPJ_EMAIL_ESPACOS = cnpjFicticio('10000003');
const CNPJ_NOVO = cnpjFicticio('10000004');
const CNPJ_CONTA_EXISTENTE = cnpjFicticio('10000005');
const CNPJ_MESMO_EMAIL = cnpjFicticio('10000006');
const CNPJ_COOLDOWN = cnpjFicticio('10000007');
const CNPJ_AUTOCADASTRO_OK = cnpjFicticio('10000008');
const CNPJ_AUTOCADASTRO_ERRO = cnpjFicticio('10000009');
const CPF_FICTICIO_EXISTENTE = '12345678909';
const CPF_FICTICIO_AUSENTE = '98765432100';

const EMAIL_NOVO = 'contato.ficticio@empresa-ficticia.test';
const EMAIL_EXISTENTE = 'conta.ja.existe@exemplo-ficticio.test';
const EMAIL_COMPARTILHADO = 'duplicado@outro-dominio.test';

function parceiroBase(overrides: Partial<Parceiro> = {}): Parceiro {
  return {
    codparc: 9001,
    nomeparc: 'OFICINA FICTICIA',
    razaosocial: 'OFICINA FICTICIA LTDA',
    cgc_cpf: CNPJ_NOVO,
    email: EMAIL_NOVO,
    telefone: '62999990000',
    cep: '74000000',
    tippessoa: 'J',
    identinscestad: 'ISENTO',
    ativo: 'S',
    cliente: 'S',
    fornecedor: 'N',
    codvend: 42,
    codtab: 1,
    codreg: 1,
    codcid: 100,
    codend: 200,
    codbai: 300,
    numend: 10,
    complemento: null,
    ...overrides,
  };
}

function estatisticas(amostras: number[]) {
  const ordenadas = [...amostras].sort((a, b) => a - b);
  const soma = ordenadas.reduce((acc, v) => acc + v, 0);
  const meio = Math.floor(ordenadas.length / 2);
  const mediana =
    ordenadas.length % 2 === 0
      ? (ordenadas[meio - 1] + ordenadas[meio]) / 2
      : ordenadas[meio];
  const p95 = ordenadas[Math.min(ordenadas.length - 1, Math.floor(ordenadas.length * 0.95))];
  return {
    min: ordenadas[0],
    media: soma / ordenadas.length,
    mediana,
    p95,
  };
}

function criarMocks() {
  const usuariosDb = new Map<string, any>();
  let nextUserId = 100n;
  const integracoesDb = new Map<string, any>();
  const permissoesDb: Array<{ user_id: bigint; permission: string }> = [];
  const parceirosErp = new Map<string, Parceiro>();

  const resetar = () => {
    usuariosDb.clear();
    integracoesDb.clear();
    permissoesDb.length = 0;
    parceirosErp.clear();
    nextUserId = 100n;

    parceirosErp.set(
      CNPJ_SEM_EMAIL,
      parceiroBase({ codparc: 9002, cgc_cpf: CNPJ_SEM_EMAIL, email: null }),
    );
    parceirosErp.set(
      CNPJ_EMAIL_ESPACOS,
      parceiroBase({ codparc: 9003, cgc_cpf: CNPJ_EMAIL_ESPACOS, email: '   ' }),
    );
    parceirosErp.set(
      CNPJ_NOVO,
      parceiroBase({ codparc: 9004, cgc_cpf: CNPJ_NOVO, email: EMAIL_NOVO }),
    );
    parceirosErp.set(
      CNPJ_CONTA_EXISTENTE,
      parceiroBase({
        codparc: 9005,
        cgc_cpf: CNPJ_CONTA_EXISTENTE,
        email: EMAIL_EXISTENTE,
      }),
    );
    parceirosErp.set(
      CNPJ_MESMO_EMAIL,
      parceiroBase({
        codparc: 9006,
        cgc_cpf: CNPJ_MESMO_EMAIL,
        email: EMAIL_COMPARTILHADO,
      }),
    );
    parceirosErp.set(
      CNPJ_COOLDOWN,
      parceiroBase({
        codparc: 9007,
        cgc_cpf: CNPJ_COOLDOWN,
        email: 'cooldown@exemplo-ficticio.test',
      }),
    );
    // Simula CPF presente no ERP para provar que a rota não o consulta.
    parceirosErp.set(
      CPF_FICTICIO_EXISTENTE,
      parceiroBase({
        codparc: 9099,
        cgc_cpf: CPF_FICTICIO_EXISTENTE,
        tippessoa: 'F',
        email: 'pf@exemplo-ficticio.test',
      }),
    );

    usuariosDb.set(CNPJ_CONTA_EXISTENTE, {
      id: 1n,
      documento: CNPJ_CONTA_EXISTENTE,
      email: EMAIL_EXISTENTE,
      password: '$2b$10$hashficticioexistente',
      email_verified_at: new Date(),
    });
    usuariosDb.set('outro-dono-email', {
      id: 2n,
      documento: cnpjFicticio('19999999'),
      email: EMAIL_COMPARTILHADO,
      password: '$2b$10$hashficticiooutro',
      email_verified_at: new Date(),
    });
  };

  resetar();

  const prisma = {
    users: {
      findFirst: jest.fn(async ({ where }: any) => {
        if (where?.documento) {
          return usuariosDb.get(where.documento) ?? null;
        }
        if (where?.email?.equals) {
          const alvo = String(where.email.equals).toLowerCase();
          const excluirDoc = where.OR?.find((c: any) => c?.documento?.not)?.documento?.not;
          for (const u of usuariosDb.values()) {
            if (
              String(u.email ?? '').toLowerCase() === alvo &&
              (u.documento === null || u.documento !== excluirDoc)
            ) {
              return { id: u.id };
            }
          }
          return null;
        }
        return null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const criado = { ...data, id: nextUserId++ };
        usuariosDb.set(data.documento, criado);
        return criado;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        for (const [k, u] of usuariosDb.entries()) {
          if (u.id === where.id) {
            const atualizado = { ...u, ...data };
            usuariosDb.set(k, atualizado);
            return atualizado;
          }
        }
        throw new Error('Usuário não encontrado no mock');
      }),
    },
    user_integrations: {
      findFirst: jest.fn(async ({ where }: any) => {
        const doc = where?.users?.documento;
        const user = usuariosDb.get(doc);
        if (!user) return null;
        const integ = integracoesDb.get(`${user.id}:company`);
        return integ ? { ...integ, users: user } : null;
      }),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const key = `${where.user_id_type.user_id}:${where.user_id_type.type}`;
        const atual = integracoesDb.get(key);
        const salvo = atual ? { ...atual, ...update } : { ...create };
        integracoesDb.set(key, salvo);
        return salvo;
      }),
    },
    user_permissions: {
      createMany: jest.fn(async ({ data }: any) => {
        permissoesDb.push(...data);
        return { count: data.length };
      }),
    },
  };

  const sankhya = {
    findParceiroByDocumento: jest.fn(async (documento: string) => {
      return parceirosErp.get(documento) ?? null;
    }),
    findFallbackSeller: jest.fn(async () => ({ codvend: 99 })),
  };

  const mail = {
    exigirIntervaloCodigo: jest.fn(async (email: string) => {
      if (email === 'cooldown@exemplo-ficticio.test') {
        throw new HttpException(
          'Já enviamos um código para este e-mail.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }),
    sendVerificationCode: jest.fn<Promise<void>, [string, string, string]>(
      async () => undefined,
    ),
  };

  const customers = {
    create: jest.fn(async (dto: any) => {
      if (dto.document === CNPJ_AUTOCADASTRO_ERRO) {
        throw new BadRequestException('CEP inválido no ERP');
      }
      parceirosErp.set(
        dto.document,
        parceiroBase({
          codparc: 9010,
          cgc_cpf: dto.document,
          email: dto.email ?? 'autocadastro@exemplo-ficticio.test',
        }),
      );
      return { codparc: 9010 };
    }),
  };

  return { prisma, sankhya, mail, customers, usuariosDb, resetar };
}

describe('POST /api/user — resposta uniforme, anti-enumeração, rate limit e varredura (B2B-16)', () => {
  let app: INestApplication;
  let mocks: ReturnType<typeof criarMocks>;
  let scanDetector: RegisterScanDetector;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    mocks = criarMocks();

    const modulo = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'default', limit: 12_000, ttl: 60_000 }]),
      ],
      controllers: [UserController],
      providers: [
        UserService,
        RegisterScanDetector,
        { provide: PrismaService, useValue: mocks.prisma },
        { provide: SankhyaRepository, useValue: mocks.sankhya },
        { provide: MailService, useValue: mocks.mail },
        { provide: CustomerService, useValue: mocks.customers },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
      ],
    }).compile();

    scanDetector = modulo.get(RegisterScanDetector);
    app = modulo.createNestApplication({ logger: false });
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

  let contadorIp = 1;
  const proximoIp = () => `198.51.100.${contadorIp++}`;

  beforeEach(() => {
    mocks.resetar();
    scanDetector.limpar();
    jest.clearAllMocks();
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  const postUser = (body: Record<string, unknown>, ip = proximoIp()) =>
    request(app.getHttpServer())
      .post('/user')
      .set('X-API-KEY', API_KEY)
      .set('CF-Connecting-IP', ip)
      .send(body);

  describe('resposta uniforme e ausência de e-mail/domínio', () => {
    it('via HTTP POST /user devolve o mesmo status 200 e o mesmo corpo para os 4 cenários principais de CNPJ', async () => {
      const cenariosHttp = [
        { nome: 'CNPJ inexistente', cnpj: CNPJ_INEXISTENTE },
        { nome: 'cliente sem e-mail', cnpj: CNPJ_SEM_EMAIL },
        { nome: 'cliente com e-mail e sem conta', cnpj: CNPJ_NOVO },
        { nome: 'conta já existente', cnpj: CNPJ_CONTA_EXISTENTE },
      ];

      const esperado = {
        status: 'success',
        data: { detalhes: REGISTER_UNIFORM_MESSAGE },
      };

      // 4 chamadas seguidas ficam dentro do limite de 5/min e exercitam toda
      // a pilha HTTP (ValidationPipe, ApiKeyGuard, ThrottlerGuard,
      // ResponseWrapInterceptor e HttpExceptionFilter).
      for (const c of cenariosHttp) {
        const res = await postUser({ cgc_cpf: c.cnpj, password: SENHA_TESTE }).expect(200);
        expect(res.body).toEqual(esperado);

        const texto = JSON.stringify(res.body);
        expect(texto).not.toContain('@');
        expect(texto).not.toContain('*');
        expect(texto).not.toMatch(/empresa-ficticia|exemplo-ficticio|outro-dominio/i);
      }

      // Apenas o CNPJ_NOVO deve ter gravado usuário e disparado envio de código.
      expect(mocks.prisma.users.create).toHaveBeenCalledTimes(1);
      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledTimes(1);
      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledWith(
        EMAIL_NOVO,
        expect.stringMatching(/^\d{6}$/),
        '1 hora',
      );
    });

    it('mantém a mesma resposta uniforme para e-mail em branco, e-mail já usado em outra conta e cooldown ativo', async () => {
      const service = app.get(UserService);
      const cenariosExtras = [
        CNPJ_EMAIL_ESPACOS,
        CNPJ_MESMO_EMAIL,
        CNPJ_COOLDOWN,
      ];

      for (const cnpj of cenariosExtras) {
        const detalhes = await service.register(cnpj, SENHA_TESTE);
        expect(detalhes).toBe(REGISTER_UNIFORM_MESSAGE);
        expect(detalhes).not.toContain('@');
        expect(detalhes).not.toContain('*');
        expect(detalhes).not.toMatch(/empresa-ficticia|exemplo-ficticio|outro-dominio/i);
      }

      expect(mocks.prisma.users.create).not.toHaveBeenCalled();
      expect(mocks.prisma.users.update).not.toHaveBeenCalled();
      expect(mocks.mail.sendVerificationCode).not.toHaveBeenCalled();
    });

    it('autocadastro com erro 4xx no ERP devolve a mesma resposta uniforme 200 sem virar oráculo', async () => {
      const service = app.get(UserService);
      const detalhes = await service.register(CNPJ_AUTOCADASTRO_ERRO, SENHA_TESTE, {
        name: 'EMPRESA FICTICIA',
        document: CNPJ_AUTOCADASTRO_ERRO,
        person_type: 'J',
        postal_code: '00000000',
        email: 'nao-vazar@dominio-ficticio.test',
      });

      expect(detalhes).toBe(REGISTER_UNIFORM_MESSAGE);
      expect(detalhes).not.toContain('@');
      expect(mocks.prisma.users.create).not.toHaveBeenCalled();
      expect(mocks.mail.sendVerificationCode).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const logMsg = String(warnSpy.mock.calls[0][0]);
      expect(logMsg).not.toContain(CNPJ_AUTOCADASTRO_ERRO);
      expect(logMsg).not.toContain('nao-vazar@dominio-ficticio.test');
    });

    it('falha no envio de e-mail em segundo plano é tratada sem derrubar a resposta e sem logar o e-mail', async () => {
      mocks.mail.sendVerificationCode.mockRejectedValueOnce(new Error('SMTP timeout'));
      const service = app.get(UserService);

      const detalhes = await service.register(CNPJ_NOVO, SENHA_TESTE);
      // Aguarda microtask do .catch() em segundo plano.
      await new Promise((r) => setImmediate(r));

      expect(detalhes).toBe(REGISTER_UNIFORM_MESSAGE);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(String(errorSpy.mock.calls[0][0])).not.toContain(EMAIL_NOVO);
    });
  });

  describe('CPF (não PJ) não revela existência na base', () => {
    it('responde 400 idêntico para CPF existente e ausente sem consultar ERP nem Postgres', async () => {
      const moduloCpf = await Test.createTestingModule({
        controllers: [UserController],
        providers: [
          UserService,
          RegisterScanDetector,
          { provide: PrismaService, useValue: mocks.prisma },
          { provide: SankhyaRepository, useValue: mocks.sankhya },
          { provide: MailService, useValue: mocks.mail },
          { provide: CustomerService, useValue: mocks.customers },
          { provide: APP_GUARD, useClass: ApiKeyGuard },
        ],
      }).compile();

      const appCpf = moduloCpf.createNestApplication({ logger: false });
      appCpf.useGlobalPipes(
        new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
      );
      appCpf.useGlobalInterceptors(new ResponseWrapInterceptor());
      appCpf.useGlobalFilters(new HttpExceptionFilter());
      await appCpf.init();

      try {
        const resExistente = await request(appCpf.getHttpServer())
          .post('/user')
          .set('X-API-KEY', API_KEY)
          .send({ cgc_cpf: CPF_FICTICIO_EXISTENTE, password: SENHA_TESTE })
          .expect(400);

        const resAusente = await request(appCpf.getHttpServer())
          .post('/user')
          .set('X-API-KEY', API_KEY)
          .send({ cgc_cpf: CPF_FICTICIO_AUSENTE, password: SENHA_TESTE })
          .expect(400);

        expect(resExistente.body).toEqual({
          status: 'bad_request',
          trace_id: expect.any(String),
          show: true,
          error: 'Apenas pessoas jurídicas podem criar uma conta B2B',
        });
        expect({ ...resExistente.body, trace_id: 'fixed' }).toEqual({
          ...resAusente.body,
          trace_id: 'fixed',
        });
        expect(mocks.sankhya.findParceiroByDocumento).not.toHaveBeenCalled();
        expect(mocks.prisma.users.findFirst).not.toHaveBeenCalled();
      } finally {
        await appCpf.close();
      }
    });
  });

  describe('fluxo /entrar -> /entrar/verificar', () => {
    it('cliente válido recebe código de 6 dígitos por e-mail e confirma em PUT /user/verify', async () => {
      const service = app.get(UserService);

      const detalhes = await service.register(CNPJ_NOVO, SENHA_TESTE);
      expect(detalhes).toBe(REGISTER_UNIFORM_MESSAGE);

      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledTimes(1);
      const [emailDestino, codigoEnviado, duracao] =
        mocks.mail.sendVerificationCode.mock.calls[0];
      expect(emailDestino).toBe(EMAIL_NOVO);
      expect(codigoEnviado).toMatch(/^\d{6}$/);
      expect(duracao).toBe('1 hora');

      const resVerify = await request(app.getHttpServer())
        .put('/user/verify')
        .set('X-API-KEY', API_KEY)
        .send({ cgc_cpf: CNPJ_NOVO, code: codigoEnviado })
        .expect(200);

      expect(resVerify.body).toEqual({
        status: 'success',
        data: { detalhes: 'Usuário verificado com sucesso' },
      });
      expect(mocks.usuariosDb.get(CNPJ_NOVO)?.email_verified_at).toBeInstanceOf(Date);
    });

    it('autocadastro válido cria parceiro, grava conta e dispara código de verificação', async () => {
      const service = app.get(UserService);

      const detalhes = await service.register(CNPJ_AUTOCADASTRO_OK, SENHA_TESTE, {
        name: 'AUTOPECAS FICTICIA',
        document: CNPJ_AUTOCADASTRO_OK,
        person_type: 'J',
        postal_code: '74000000',
        email: 'autocadastro@exemplo-ficticio.test',
      });

      expect(detalhes).toBe(REGISTER_UNIFORM_MESSAGE);
      expect(mocks.customers.create).toHaveBeenCalledTimes(1);
      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledWith(
        'autocadastro@exemplo-ficticio.test',
        expect.stringMatching(/^\d{6}$/),
        '1 hora',
      );
    });
  });

  describe('rate limit por IP (HTTP 429)', () => {
    it('decora POST /user com @Throttle de 5 req/min', () => {
      const handler = UserController.prototype.register;
      expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(5);
      expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
    });

    it('responde 429 na 6ª requisição seguida do mesmo IP', async () => {
      // Instância isolada para garantir balde limpo no ThrottlerGuard.
      const moduloLocal = await Test.createTestingModule({
        imports: [
          ThrottlerModule.forRoot([{ name: 'default', limit: 12_000, ttl: 60_000 }]),
        ],
        controllers: [UserController],
        providers: [
          {
            provide: UserService,
            useValue: { register: jest.fn(async () => REGISTER_UNIFORM_MESSAGE) },
          },
          RegisterScanDetector,
          { provide: APP_GUARD, useClass: ApiKeyGuard },
          { provide: APP_GUARD, useClass: ThrottlerGuard },
        ],
      }).compile();

      const appLocal = moduloLocal.createNestApplication({ logger: false });
      appLocal.useGlobalPipes(
        new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
      );
      appLocal.useGlobalInterceptors(new ResponseWrapInterceptor());
      appLocal.useGlobalFilters(new HttpExceptionFilter());
      await appLocal.init();

      try {
        for (let i = 1; i <= 5; i++) {
          const res = await request(appLocal.getHttpServer())
            .post('/user')
            .set('X-API-KEY', API_KEY)
            .send({ cgc_cpf: cnpjFicticio(`2000000${i}`), password: SENHA_TESTE })
            .expect(200);

          expect(res.body).toEqual({
            status: 'success',
            data: { detalhes: REGISTER_UNIFORM_MESSAGE },
          });
        }

        // 6ª tentativa seguida do mesmo IP -> 429 Too Many Requests.
        const bloqueada = await request(appLocal.getHttpServer())
          .post('/user')
          .set('X-API-KEY', API_KEY)
          .send({ cgc_cpf: cnpjFicticio('20000006'), password: SENHA_TESTE })
          .expect(429);

        expect(JSON.stringify(bloqueada.body)).not.toContain('@');
      } finally {
        await appLocal.close();
      }
    });
  });

  describe('detecção de varredura sequencial de CNPJs', () => {
    it('registra alerta em log ao atingir 5 CNPJs distintos do mesmo IP sem vazar CNPJ completo nem e-mail', () => {
      const detector = new RegisterScanDetector();
      const ip = '203.0.113.50';
      const sequencia = [1, 2, 3, 4, 5].map((n) => cnpjFicticio(`3000000${n}`));

      for (let i = 0; i < 4; i++) {
        const res = detector.registrar(ip, sequencia[i], 1_000_000 + i * 1_000);
        expect(res.suspeito).toBe(false);
        expect(res.documentosDistintos).toBe(i + 1);
      }
      expect(warnSpy).not.toHaveBeenCalled();

      const quinto = detector.registrar(ip, sequencia[4], 1_005_000);
      expect(quinto.suspeito).toBe(true);
      expect(quinto.documentosDistintos).toBe(5);
      expect(warnSpy).toHaveBeenCalledTimes(1);

      const mensagemLog = String(warnSpy.mock.calls[0][0]);
      expect(mensagemLog).toContain(ip);
      expect(mensagemLog).toContain('5 documentos distintos');
      for (const cnpj of sequencia) {
        expect(mensagemLog).not.toContain(cnpj);
      }
      expect(mensagemLog).not.toContain('@');
    });

    it('não dispara alerta quando o mesmo IP repete o mesmo CNPJ', () => {
      const detector = new RegisterScanDetector();
      const ip = '203.0.113.51';

      for (let i = 0; i < 8; i++) {
        const res = detector.registrar(ip, CNPJ_NOVO, 1_000_000 + i * 500);
        expect(res.suspeito).toBe(false);
        expect(res.documentosDistintos).toBe(1);
      }
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('isola contagens entre IPs distintos e resolve CF-Connecting-IP corretamente', () => {
      expect(
        resolverIpCliente(
          { headers: { 'cf-connecting-ip': ' 198.51.100.9 ' }, ip: '172.18.0.2' },
          true,
        ),
      ).toBe('198.51.100.9');
      expect(
        resolverIpCliente(
          { headers: { 'cf-connecting-ip': '198.51.100.9' }, ip: '172.18.0.2' },
          false,
        ),
      ).toBe('172.18.0.2');

      const detector = new RegisterScanDetector();
      for (let i = 1; i <= 4; i++) {
        detector.registrar('198.51.100.10', cnpjFicticio(`4000000${i}`), 1_000_000);
        detector.registrar('198.51.100.11', cnpjFicticio(`4000000${i}`), 1_000_000);
      }
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('aciona detector de varredura pela rota HTTP POST /user', async () => {
      const ip = proximoIp();
      const sequencia = [1, 2, 3, 4, 5].map((n) => cnpjFicticio(`5000000${n}`));

      // Usa app dedicada sem bater no limite compartilhado de outros testes.
      const moduloLocal = await Test.createTestingModule({
        imports: [
          ThrottlerModule.forRoot([{ name: 'default', limit: 12_000, ttl: 60_000 }]),
        ],
        controllers: [UserController],
        providers: [
          {
            provide: UserService,
            useValue: { register: jest.fn(async () => REGISTER_UNIFORM_MESSAGE) },
          },
          RegisterScanDetector,
          { provide: APP_GUARD, useClass: ApiKeyGuard },
          { provide: APP_GUARD, useClass: ThrottlerGuard },
        ],
      }).compile();

      const appLocal = moduloLocal.createNestApplication({ logger: false });
      appLocal.useGlobalPipes(
        new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
      );
      appLocal.useGlobalInterceptors(new ResponseWrapInterceptor());
      appLocal.useGlobalFilters(new HttpExceptionFilter());
      await appLocal.init();

      try {
        for (const cnpj of sequencia) {
          await request(appLocal.getHttpServer())
            .post('/user')
            .set('X-API-KEY', API_KEY)
            .set('CF-Connecting-IP', ip)
            .send({ cgc_cpf: cnpj, password: SENHA_TESTE })
            .expect(200);
        }

        expect(warnSpy).toHaveBeenCalledTimes(1);
        const logMsg = String(warnSpy.mock.calls[0][0]);
        expect(logMsg).toContain(ip);
        expect(logMsg).toContain('5 documentos distintos');
        for (const cnpj of sequencia) expect(logMsg).not.toContain(cnpj);
      } finally {
        await appLocal.close();
      }
    });
  });

  describe('equalização de tempo de resposta em amostra repetida', () => {
    it(
      'diferença de tempo entre os 4 cenários não permite distingui-los mesmo com SMTP lento (400ms)',
      async () => {
        const atrasar = (ms: number) => new Promise((r) => setTimeout(r, ms));
        const pendentesSmtp: NodeJS.Timeout[] = [];

        const service = app.get(UserService);

        // Simula latência realista de banco local (15ms) na gravação e SMTP lento (400ms).
        mocks.prisma.users.create.mockImplementation(async ({ data }: any) => {
          await atrasar(15);
          return { ...data, id: 500n };
        });
        mocks.mail.sendVerificationCode.mockImplementation(
          () =>
            new Promise<void>((resolve) => {
              const t = setTimeout(resolve, 400);
              pendentesSmtp.push(t);
            }),
        );

        const cenarios = [
          { chave: 'inexistente', cnpj: CNPJ_INEXISTENTE },
          { chave: 'sem_email', cnpj: CNPJ_SEM_EMAIL },
          { chave: 'novo_cadastro', cnpj: CNPJ_NOVO },
          { chave: 'conta_existente', cnpj: CNPJ_CONTA_EXISTENTE },
        ] as const;

        const tempos: Record<string, number[]> = {
          inexistente: [],
          sem_email: [],
          novo_cadastro: [],
          conta_existente: [],
        };

        const AMOSTRAS = 10;

        // Warmup de 1 chamada para estabilizar JIT/bcrypt antes da medição.
        await service.register(CNPJ_INEXISTENTE, SENHA_TESTE);

        // Executa amostras intercaladas para evitar viés temporal de CPU.
        for (let i = 0; i < AMOSTRAS; i++) {
          for (const c of cenarios) {
            const t0 = performance.now();
            const msg = await service.register(c.cnpj, SENHA_TESTE);
            const duracao = performance.now() - t0;

            expect(msg).toBe(REGISTER_UNIFORM_MESSAGE);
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

        // Envio de SMTP (400ms) não bloqueia o retorno da rota.
        expect(resumo.novo_cadastro.mediana).toBeLessThan(380);
        expect(resumo.novo_cadastro.mediana).toBeGreaterThanOrEqual(
          MIN_REGISTER_DURATION_MS - 5,
        );

        // Medianas e médias ficam coladas entre os 4 cenários (diferença irrelevante).
        expect(deltaMedianas).toBeLessThan(25);
        expect(deltaMedias).toBeLessThan(25);
      },
      30_000,
    );
  });
});
