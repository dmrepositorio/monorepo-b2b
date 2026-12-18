import 'reflect-metadata';
import {
  BadRequestException,
  INestApplication,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import * as bcrypt from 'bcrypt';
import * as nodemailer from 'nodemailer';
import request from 'supertest';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { ClientIpThrottlerGuard } from '../../common/throttle/client-ip-throttler.guard';
import { isCnpj } from '../../common/utils/documento.util';
import { PrismaService } from '../../prisma/prisma.service';
import { CustomerService } from '../customer/customer.service';
import {
  EscopoCooldown,
  MailService,
  ReservaIntervaloCodigo,
} from '../mail/mail.service';
import { SettingsService } from '../settings/settings.service';
import type { Parceiro } from '../sankhya/sankhya.repository';
import { ContasErpService } from '../erp-gateway/contas-erp.service';
import { ClientesGravacaoService } from '../erp-gateway/clientes-gravacao.service';
import { UserController } from './user.controller';
import {
  MAX_CONCURRENT_REGISTER_JOBS,
  REDEFINE_UNIFORM_MESSAGE,
  USER_UNIFORM_MESSAGE,
  UserService,
} from './user.service';
import { RegisterScanDetector } from './register-scan-detector.service';
import * as scanDetectorModule from './register-scan-detector.service';

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(),
}));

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
const CNPJ_ERP_500 = cnpjFicticio('10000010');
const CPF_FICTICIO_EXISTENTE = '12345678909';
const CPF_FICTICIO_AUSENTE = '98765432100';

const EMAIL_NOVO = 'contato.ficticio@empresa-ficticia.test';
const EMAIL_EXISTENTE = 'conta.ja.existe@exemplo-ficticio.test';
const EMAIL_COMPARTILHADO = 'duplicado@outro-dominio.test';
const EMAIL_COOLDOWN = 'cooldown@exemplo-ficticio.test';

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
  const p95 =
    ordenadas[Math.min(ordenadas.length - 1, Math.floor(ordenadas.length * 0.95))];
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
  const contatosErp = new Map<number, string[]>();
  const reservasAtivas = new Map<string, number>();

  const resetar = () => {
    usuariosDb.clear();
    integracoesDb.clear();
    permissoesDb.length = 0;
    parceirosErp.clear();
    contatosErp.clear();
    reservasAtivas.clear();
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
        email: EMAIL_COOLDOWN,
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
          const excluirDoc = where.OR?.find((c: any) => c?.documento?.not)?.documento
            ?.not;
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

  // ERP pela API Gateway: leituras (ContasErpService) e o e-mail gravado
  // pelo DatasetSP.save (ClientesGravacaoService.alterar).
  const erp = {
    clienteAtivoPorDocumento: jest.fn(async (documento: string) => {
      if (documento === CNPJ_ERP_500) {
        throw new Error(`ORA-12541 falha ERP para ${documento} ${EMAIL_NOVO}`);
      }
      return parceirosErp.get(documento) ?? null;
    }),
    vendedorPadrao: jest.fn(async () => 99),
    emailsDeContato: jest.fn(
      async (codparc: number) => contatosErp.get(codparc) ?? [],
    ),
    alterar: jest.fn(async () => undefined),
  };

  const mail = {
    estaEmCooldown: jest.fn(
      async (email: string, escopo: EscopoCooldown = 'codigo'): Promise<boolean> => {
        const normalizado = email.trim().toLowerCase();
        const chave = `${escopo}:${normalizado}`;
        return normalizado === EMAIL_COOLDOWN || reservasAtivas.has(chave);
      },
    ),
    reservarIntervaloCodigo: jest.fn(
      async (
        email: string,
        escopo: EscopoCooldown = 'codigo',
      ): Promise<ReservaIntervaloCodigo> => {
        const normalizado = email.trim().toLowerCase();
        const chave = `${escopo}:${normalizado}`;
        if (normalizado === EMAIL_COOLDOWN || reservasAtivas.has(chave)) {
          return { permitido: false, escopo };
        }
        const token = Date.now();
        reservasAtivas.set(chave, token);
        return { permitido: true, token, escopo };
      },
    ),
    liberarReservaCodigo: jest.fn(
      (email: string, token?: number, escopo: EscopoCooldown = 'codigo') => {
        if (token === undefined) return;
        const chave = `${escopo}:${email.trim().toLowerCase()}`;
        if (reservasAtivas.get(chave) === token) {
          reservasAtivas.delete(chave);
        }
      },
    ),
    sendVerificationCode: jest.fn<Promise<boolean>, [string, string, string, unknown?]>(
      async () => true,
    ),
    sendAccountAlreadyExistsNotice: jest.fn<Promise<boolean>, [string, unknown?]>(
      async () => true,
    ),
    sendEmailAlreadyInUseNotice: jest.fn<Promise<boolean>, [string, unknown?]>(
      async () => true,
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

  return {
    prisma,
    erp,
    mail,
    customers,
    usuariosDb,
    parceirosErp,
    contatosErp,
    reservasAtivas,
    resetar,
  };
}

describe('POST /api/user — resposta uniforme, e-mails E1/E2/E3, background, rate limit e varredura (B2B-16)', () => {
  let app: INestApplication;
  let mocks: ReturnType<typeof criarMocks>;
  let scanDetector: RegisterScanDetector;
  let userService: UserService;
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  const ENV_KEYS = [
    'USER_REGISTER_THROTTLE_LIMIT',
    'USER_REGISTER_THROTTLE_TTL_MS',
    'THROTTLE_TRUST_PROXY_HEADERS',
  ] as const;

  const clearEnv = () => {
    for (const k of ENV_KEYS) delete process.env[k];
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    clearEnv();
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
        { provide: ContasErpService, useValue: mocks.erp },
        { provide: ClientesGravacaoService, useValue: mocks.erp },
        { provide: MailService, useValue: mocks.mail },
        { provide: CustomerService, useValue: mocks.customers },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: ClientIpThrottlerGuard },
      ],
    }).compile();

    scanDetector = modulo.get(RegisterScanDetector);
    userService = modulo.get(UserService);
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
    await userService.aguardarCadastrosPendentes();
    clearEnv();
    await app.close();
  });

  let contadorIp = 1;
  const proximoIp = () => `198.51.100.${contadorIp++}`;

  beforeEach(() => {
    clearEnv();
    mocks.resetar();
    scanDetector.limpar();
    jest.clearAllMocks();
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await userService.aguardarCadastrosPendentes();
    logSpy.mockRestore();
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  const postUser = (body: Record<string, unknown>, ip = proximoIp()) =>
    request(app.getHttpServer())
      .post('/user')
      .set('X-API-KEY', API_KEY)
      .set('CF-Connecting-IP', ip)
      .send(body);

  describe('D1 + D2: resposta uniforme, e-mails E1/E2/E3 e silêncio nos demais casos', () => {
    it('devolve exatamente a constante D1 com HTTP 200 e sem e-mail/domínio para todos os cenários de CNPJ', async () => {
      expect(USER_UNIFORM_MESSAGE).toBe(
        'Enviamos um e-mail para o endereço cadastrado desse CNPJ, com o código ou com o que precisa ser corrigido. Se não receber em alguns minutos, fale com o seu vendedor.',
      );

      const cenarios = [
        CNPJ_INEXISTENTE,
        CNPJ_SEM_EMAIL,
        CNPJ_EMAIL_ESPACOS,
        CNPJ_NOVO,
        CNPJ_CONTA_EXISTENTE,
        CNPJ_MESMO_EMAIL,
        CNPJ_COOLDOWN,
        CNPJ_ERP_500,
      ];

      const esperado = {
        status: 'success',
        data: { detalhes: USER_UNIFORM_MESSAGE },
      };

      for (const cnpj of cenarios) {
        const res = await postUser({ cgc_cpf: cnpj, password: SENHA_TESTE }).expect(200);
        expect(res.body).toEqual(esperado);

        const texto = JSON.stringify(res.body);
        expect(texto).not.toContain('@');
        expect(texto).not.toContain('*');
        expect(texto).not.toMatch(/empresa-ficticia|exemplo-ficticio|outro-dominio/i);
      }

      await userService.aguardarCadastrosPendentes();

      // E1: apenas CNPJ_NOVO gravou conta e enviou código (escopo 'codigo').
      expect(mocks.prisma.users.create).toHaveBeenCalledTimes(1);
      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledTimes(1);
      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledWith(
        EMAIL_NOVO,
        expect.stringMatching(/^\d{6}$/),
        '1 hora',
        { reserva: expect.objectContaining({ permitido: true, escopo: 'codigo' }) },
      );

      // E2: CNPJ_CONTA_EXISTENTE recebeu aviso de conta já existente (escopo 'aviso').
      expect(mocks.mail.sendAccountAlreadyExistsNotice).toHaveBeenCalledTimes(1);
      expect(mocks.mail.sendAccountAlreadyExistsNotice).toHaveBeenCalledWith(
        EMAIL_EXISTENTE,
        { reserva: expect.objectContaining({ permitido: true, escopo: 'aviso' }) },
      );

      // E3: CNPJ_MESMO_EMAIL recebeu aviso de e-mail já em uso em outra conta (escopo 'aviso').
      expect(mocks.mail.sendEmailAlreadyInUseNotice).toHaveBeenCalledTimes(1);
      expect(mocks.mail.sendEmailAlreadyInUseNotice).toHaveBeenCalledWith(
        EMAIL_COMPARTILHADO,
        { reserva: expect.objectContaining({ permitido: true, escopo: 'aviso' }) },
      );

      // Erro 500 do ERP ficou só em log, sem CNPJ completo nem e-mail.
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const errLog = String(errorSpy.mock.calls[0][0]);
      expect(errLog).not.toContain(CNPJ_ERP_500);
      expect(errLog).not.toContain(EMAIL_NOVO);
      expect(errLog).not.toContain('@');
    });

    it('nunca envia e-mail para endereço digitado pelo usuário quando o CNPJ já existe no ERP', async () => {
      await postUser({
        cgc_cpf: CNPJ_CONTA_EXISTENTE,
        password: SENHA_TESTE,
        cadastro: {
          name: 'ATACANTE',
          document: CNPJ_CONTA_EXISTENTE,
          person_type: 'J',
          postal_code: '74000000',
          email: 'atacante@malicioso.test',
        },
      }).expect(200);

      await userService.aguardarCadastrosPendentes();

      expect(mocks.mail.sendAccountAlreadyExistsNotice).toHaveBeenCalledTimes(1);
      expect(mocks.mail.sendAccountAlreadyExistsNotice).toHaveBeenCalledWith(
        EMAIL_EXISTENTE,
        expect.any(Object),
      );
      expect(mocks.customers.create).not.toHaveBeenCalled();
    });

    it('E2 e E3 compartilham o escopo "aviso" isolado de "codigo" (E1/redefine/regenerate) e falha libera apenas seu escopo', async () => {
      // Primeira chamada E2 -> envia e reserva cooldown no escopo 'aviso'.
      await userService.register(CNPJ_CONTA_EXISTENTE, SENHA_TESTE);
      await userService.aguardarCadastrosPendentes();
      expect(mocks.mail.sendAccountAlreadyExistsNotice).toHaveBeenCalledTimes(1);
      expect(mocks.reservasAtivas.has(`aviso:${EMAIL_EXISTENTE}`)).toBe(true);
      expect(mocks.reservasAtivas.has(`codigo:${EMAIL_EXISTENTE}`)).toBe(false);

      // Segunda chamada E2 no mesmo endereço -> bloqueada pelo cooldown de 'aviso' (não reenvia).
      await userService.register(CNPJ_CONTA_EXISTENTE, SENHA_TESTE);
      await userService.aguardarCadastrosPendentes();
      expect(mocks.mail.sendAccountAlreadyExistsNotice).toHaveBeenCalledTimes(1);

      // Escopo 'codigo' para EMAIL_EXISTENTE continua livre (não bloqueado por E2).
      const reservaCodigo = await mocks.mail.reservarIntervaloCodigo(
        EMAIL_EXISTENTE,
        'codigo',
      );
      expect(reservaCodigo.permitido).toBe(true);

      // Escopo 'codigo' ativo para EMAIL_COMPARTILHADO NÃO bloqueia E3 ('aviso').
      const reservaCodigoComp = await mocks.mail.reservarIntervaloCodigo(
        EMAIL_COMPARTILHADO,
        'codigo',
      );
      expect(reservaCodigoComp.permitido).toBe(true);

      // Falha SMTP (retorno false) no E3 libera apenas 'aviso', preservando 'codigo'.
      mocks.mail.sendEmailAlreadyInUseNotice.mockResolvedValueOnce(false);
      await userService.register(CNPJ_MESMO_EMAIL, SENHA_TESTE);
      await userService.aguardarCadastrosPendentes();
      expect(mocks.mail.liberarReservaCodigo).toHaveBeenCalledWith(
        EMAIL_COMPARTILHADO,
        expect.any(Number),
        'aviso',
      );
      expect(mocks.reservasAtivas.has(`aviso:${EMAIL_COMPARTILHADO}`)).toBe(false);
      expect(mocks.reservasAtivas.has(`codigo:${EMAIL_COMPARTILHADO}`)).toBe(true);

      // Cooldown de 'aviso' liberado -> nova tentativa de E3 dispara normalmente.
      await userService.register(CNPJ_MESMO_EMAIL, SENHA_TESTE);
      await userService.aguardarCadastrosPendentes();
      expect(mocks.mail.sendEmailAlreadyInUseNotice).toHaveBeenCalledTimes(2);
    });

    it('autocadastro recusado (4xx no ERP) devolve 200 uniforme, não envia e-mail e loga warn sem CNPJ/e-mail', async () => {
      const detalhes = await userService.register(CNPJ_AUTOCADASTRO_ERRO, SENHA_TESTE, {
        name: 'EMPRESA FICTICIA',
        document: CNPJ_AUTOCADASTRO_ERRO,
        person_type: 'J',
        postal_code: '00000000',
        email: 'nao-vazar@dominio-ficticio.test',
      });
      await userService.aguardarCadastrosPendentes();

      expect(detalhes).toBe(USER_UNIFORM_MESSAGE);
      expect(mocks.prisma.users.create).not.toHaveBeenCalled();
      expect(mocks.mail.sendVerificationCode).not.toHaveBeenCalled();
      expect(mocks.mail.sendAccountAlreadyExistsNotice).not.toHaveBeenCalled();
      expect(mocks.mail.sendEmailAlreadyInUseNotice).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const logMsg = String(warnSpy.mock.calls[0][0]);
      expect(logMsg).not.toContain(CNPJ_AUTOCADASTRO_ERRO);
      expect(logMsg).not.toContain('nao-vazar@dominio-ficticio.test');
    });

    it('falha no envio de E1 em segundo plano libera cooldown e loga sem CNPJ, e-mail ou código', async () => {
      mocks.mail.sendVerificationCode.mockRejectedValueOnce(
        new Error(`SMTP timeout para ${EMAIL_NOVO}`),
      );

      const detalhes = await userService.register(CNPJ_NOVO, SENHA_TESTE);
      await userService.aguardarCadastrosPendentes();

      expect(detalhes).toBe(USER_UNIFORM_MESSAGE);
      expect(mocks.mail.liberarReservaCodigo).toHaveBeenCalledTimes(1);
      expect(mocks.mail.liberarReservaCodigo).toHaveBeenCalledWith(
        EMAIL_NOVO,
        expect.any(Number),
        'codigo',
      );
      expect(mocks.reservasAtivas.has(`codigo:${EMAIL_NOVO}`)).toBe(false);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const errLog = String(errorSpy.mock.calls[0][0]);
      expect(errLog).not.toContain(EMAIL_NOVO);
      expect(errLog).not.toContain(CNPJ_NOVO);
      const [, codigoGerado] = mocks.mail.sendVerificationCode.mock.calls[0];
      expect(errLog).not.toContain(codigoGerado);
    });
  });

  describe('D3: execução em segundo plano com teto de 20 trabalhos simultâneos', () => {
    it('descarta acima de 20 trabalhos simultâneos, devolve 200 uniforme e loga warn sem CNPJ/e-mail', async () => {
      const resolvers: Array<() => void> = [];
      const origFind = mocks.erp.clienteAtivoPorDocumento.getMockImplementation()!;
      mocks.erp.clienteAtivoPorDocumento.mockImplementation(
        () =>
          new Promise<Parceiro | null>((resolve) => {
            resolvers.push(() => resolve(null));
          }),
      );

      try {
        for (let i = 1; i <= MAX_CONCURRENT_REGISTER_JOBS; i++) {
          const msg = await userService.register(
            cnpjFicticio(`6000${String(i).padStart(4, '0')}`),
            SENHA_TESTE,
          );
          expect(msg).toBe(USER_UNIFORM_MESSAGE);
        }
        expect(warnSpy).not.toHaveBeenCalled();

        // 21º trabalho simultâneo -> descartado com warn fixo [register-descartado], sem chamar ERP.
        const cnpjExtra = cnpjFicticio('60009999');
        const emailExtra = 'nao-vazar-descarte@exemplo-ficticio.test';
        const msgExtra = await userService.register(cnpjExtra, SENHA_TESTE, {
          name: 'EXTRA',
          document: cnpjExtra,
          person_type: 'J',
          postal_code: '74000000',
          email: emailExtra,
        });
        expect(msgExtra).toBe(USER_UNIFORM_MESSAGE);
        expect(mocks.erp.clienteAtivoPorDocumento).toHaveBeenCalledTimes(
          MAX_CONCURRENT_REGISTER_JOBS,
        );
        expect(warnSpy).toHaveBeenCalledTimes(1);
        const warnMsg = String(warnSpy.mock.calls[0][0]);
        expect(warnMsg.startsWith('[register-descartado]')).toBe(true);
        expect(warnMsg).toContain(`em_andamento=${MAX_CONCURRENT_REGISTER_JOBS}`);
        expect(warnMsg).not.toContain(cnpjExtra);
        expect(warnMsg).not.toContain(emailExtra);
        expect(warnMsg).not.toContain('@');

        // Restaura implementação normal, libera os 20 pendentes e confirma que novos trabalhos voltam a ser aceitos.
        mocks.erp.clienteAtivoPorDocumento.mockImplementation(origFind);
        resolvers.forEach((r) => r());
        await userService.aguardarCadastrosPendentes();

        await userService.register(cnpjExtra, SENHA_TESTE);
        await userService.aguardarCadastrosPendentes();
        expect(mocks.erp.clienteAtivoPorDocumento).toHaveBeenCalledTimes(
          MAX_CONCURRENT_REGISTER_JOBS + 1,
        );
      } finally {
        mocks.erp.clienteAtivoPorDocumento.mockImplementation(origFind);
        resolvers.forEach((r) => r());
      }
    });
  });

  describe('CPF (não PJ) não revela existência na base', () => {
    it('responde 400 idêntico para CPF existente e ausente sem consultar ERP nem Postgres', async () => {
      const resExistente = await postUser({
        cgc_cpf: CPF_FICTICIO_EXISTENTE,
        password: SENHA_TESTE,
      }).expect(400);

      const resAusente = await postUser({
        cgc_cpf: CPF_FICTICIO_AUSENTE,
        password: SENHA_TESTE,
      }).expect(400);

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
      expect(mocks.erp.clienteAtivoPorDocumento).not.toHaveBeenCalled();
      expect(mocks.prisma.users.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('fluxo /entrar -> /entrar/verificar', () => {
    it('cliente válido recebe código de 6 dígitos por e-mail e confirma em PUT /user/verify', async () => {
      const detalhes = await userService.register(CNPJ_NOVO, SENHA_TESTE);
      expect(detalhes).toBe(USER_UNIFORM_MESSAGE);
      await userService.aguardarCadastrosPendentes();

      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledTimes(1);
      const [emailDestino, codigoEnviado, duracao] =
        mocks.mail.sendVerificationCode.mock.calls[0];
      expect(emailDestino).toBe(EMAIL_NOVO);
      expect(codigoEnviado).toMatch(/^\d{6}$/);
      expect(duracao).toBe('1 hora');

      const resVerify = await request(app.getHttpServer())
        .put('/user/verify')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', proximoIp())
        .send({ cgc_cpf: CNPJ_NOVO, code: codigoEnviado })
        .expect(200);

      expect(resVerify.body).toEqual({
        status: 'success',
        data: { detalhes: 'Usuário verificado com sucesso' },
      });
      expect(mocks.usuariosDb.get(CNPJ_NOVO)?.email_verified_at).toBeInstanceOf(Date);
    });

    it('autocadastro válido cria parceiro, grava conta e dispara código de verificação', async () => {
      const detalhes = await userService.register(CNPJ_AUTOCADASTRO_OK, SENHA_TESTE, {
        name: 'AUTOPECAS FICTICIA',
        document: CNPJ_AUTOCADASTRO_OK,
        person_type: 'J',
        postal_code: '74000000',
        email: 'autocadastro@exemplo-ficticio.test',
      });
      await userService.aguardarCadastrosPendentes();

      expect(detalhes).toBe(USER_UNIFORM_MESSAGE);
      expect(mocks.customers.create).toHaveBeenCalledTimes(1);
      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledWith(
        'autocadastro@exemplo-ficticio.test',
        expect.stringMatching(/^\d{6}$/),
        '1 hora',
        expect.any(Object),
      );
    });
  });

  describe('D5: rate limit por IP real (ClientIpThrottlerGuard + env) e detector de varredura', () => {
    it('lê USER_REGISTER_THROTTLE_LIMIT e USER_REGISTER_THROTTLE_TTL_MS via throttle-config.util.ts', () => {
      const handler = UserController.prototype.register;
      const limitMeta = Reflect.getMetadata('THROTTLER:LIMITdefault', handler);
      const ttlMeta = Reflect.getMetadata('THROTTLER:TTLdefault', handler);

      expect(typeof limitMeta).toBe('function');
      expect(typeof ttlMeta).toBe('function');
      expect(limitMeta()).toBe(5);
      expect(ttlMeta()).toBe(60_000);

      process.env.USER_REGISTER_THROTTLE_LIMIT = '3';
      process.env.USER_REGISTER_THROTTLE_TTL_MS = '120000';
      expect(limitMeta()).toBe(3);
      expect(ttlMeta()).toBe(120_000);
    });

    it('responde 429 após 5 requisições seguidas do mesmo IP real sem afetar outro IP', async () => {
      const ipAtacante = proximoIp();
      const ipLegitimo = proximoIp();

      for (let i = 1; i <= 5; i++) {
        const res = await postUser(
          { cgc_cpf: cnpjFicticio(`2000000${i}`), password: SENHA_TESTE },
          ipAtacante,
        ).expect(200);
        expect(res.body).toEqual({
          status: 'success',
          data: { detalhes: USER_UNIFORM_MESSAGE },
        });
      }

      const bloqueada = await postUser(
        { cgc_cpf: cnpjFicticio('20000006'), password: SENHA_TESTE },
        ipAtacante,
      ).expect(429);
      expect(JSON.stringify(bloqueada.body)).not.toContain('@');
      expect(bloqueada.body.show).toBe(true);

      // Outro IP (CF-Connecting-IP diferente) continua passando normalmente.
      await postUser(
        { cgc_cpf: cnpjFicticio('20000007'), password: SENHA_TESTE },
        ipLegitimo,
      ).expect(200);
    });

    it('respeita limite customizado via USER_REGISTER_THROTTLE_LIMIT', async () => {
      process.env.USER_REGISTER_THROTTLE_LIMIT = '2';
      const ip = proximoIp();

      await postUser({ cgc_cpf: cnpjFicticio('21000001'), password: SENHA_TESTE }, ip).expect(200);
      await postUser({ cgc_cpf: cnpjFicticio('21000002'), password: SENHA_TESTE }, ip).expect(200);
      await postUser({ cgc_cpf: cnpjFicticio('21000003'), password: SENHA_TESTE }, ip).expect(429);
    });

    it('removeu resolverIpCliente próprio e usa resolveClientIp no detector de varredura (só log, sem CNPJ/e-mail)', async () => {
      expect('resolverIpCliente' in scanDetectorModule).toBe(false);

      const ip = proximoIp();
      const sequencia = [1, 2, 3, 4, 5].map((n) => cnpjFicticio(`5000000${n}`));

      for (const cnpj of sequencia) {
        await postUser({ cgc_cpf: cnpj, password: SENHA_TESTE }, ip).expect(200);
      }

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const logMsg = String(warnSpy.mock.calls[0][0]);
      expect(logMsg).toContain(ip);
      expect(logMsg).toContain('5 documentos distintos');
      for (const cnpj of sequencia) expect(logMsg).not.toContain(cnpj);
      expect(logMsg).not.toContain('@');
    });

    it('não dispara alerta quando o mesmo IP repete o mesmo CNPJ e isola IPs distintos', () => {
      const detector = new RegisterScanDetector();
      for (let i = 0; i < 8; i++) {
        const res = detector.registrar('203.0.113.51', CNPJ_NOVO, 1_000_000 + i * 500);
        expect(res.suspeito).toBe(false);
        expect(res.documentosDistintos).toBe(1);
      }
      for (let i = 1; i <= 4; i++) {
        detector.registrar('198.51.100.10', cnpjFicticio(`4000000${i}`), 1_000_000);
        detector.registrar('198.51.100.11', cnpjFicticio(`4000000${i}`), 1_000_000);
      }
      expect(warnSpy).not.toHaveBeenCalled();
    });
  });

  describe('Provas com MailService real: concorrência/SMTP lento (Prova b) e isolamento de escopos (Parte B)', () => {
    let appRealMail: INestApplication;
    let serviceReal: UserService;
    let sendMailMock: jest.Mock;
    let mocksReal: ReturnType<typeof criarMocks>;

    beforeEach(async () => {
      sendMailMock = jest.fn().mockResolvedValue({ messageId: 'ok' });
      (nodemailer.createTransport as jest.Mock).mockReturnValue({
        sendMail: sendMailMock,
      });
      mocksReal = criarMocks();

      // Para o teste de redefinePassword funcionar com conta existente no mesmo mock.
      mocksReal.prisma.user_integrations.findFirst.mockImplementation(
        async ({ where }: any) => {
          const doc = where?.users?.documento;
          const user = mocksReal.usuariosDb.get(doc);
          return user ? { users: user } : null;
        },
      );

      const settingsMock = {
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

      const moduloReal = await Test.createTestingModule({
        controllers: [UserController],
        providers: [
          UserService,
          MailService,
          RegisterScanDetector,
          { provide: SettingsService, useValue: settingsMock },
          { provide: PrismaService, useValue: mocksReal.prisma },
          { provide: ContasErpService, useValue: mocksReal.erp },
        { provide: ClientesGravacaoService, useValue: mocksReal.erp },
          { provide: CustomerService, useValue: mocksReal.customers },
          { provide: APP_GUARD, useClass: ApiKeyGuard },
        ],
      }).compile();

      serviceReal = moduloReal.get(UserService);
      appRealMail = moduloReal.createNestApplication({ logger: false });
      appRealMail.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          transform: true,
          forbidNonWhitelisted: true,
        }),
      );
      appRealMail.useGlobalInterceptors(new ResponseWrapInterceptor());
      appRealMail.useGlobalFilters(new HttpExceptionFilter());
      await appRealMail.listen(0);
    });

    afterEach(async () => {
      await serviceReal.aguardarCadastrosPendentes();
      await appRealMail.close();
    });

    it('Prova (b) 1: 2 POSTs seguidos do mesmo CNPJ com SMTP lento geram 1 e-mail, 1 create, 0 update e hash salvo bate com o 1º código', async () => {
      let resolverSmtp1: (() => void) | undefined;
      let sinalSmtpIniciado!: () => void;
      const smtpIniciado = new Promise<void>((resolve) => {
        sinalSmtpIniciado = resolve;
      });

      sendMailMock.mockImplementation(
        () =>
          new Promise<{ messageId: string }>((resolve) => {
            sinalSmtpIniciado();
            resolverSmtp1 = () => resolve({ messageId: 'ok-1' });
          }),
      );

      // 1º POST: grava conta (create) e dispara SMTP lento (ainda pendente).
      await request(appRealMail.getHttpServer())
        .post('/user')
        .set('X-API-KEY', API_KEY)
        .send({ cgc_cpf: CNPJ_NOVO, password: SENHA_TESTE })
        .expect(200);

      await smtpIniciado;
      expect(mocksReal.prisma.users.create).toHaveBeenCalledTimes(1);
      expect(mocksReal.prisma.users.update).not.toHaveBeenCalled();
      expect(sendMailMock).toHaveBeenCalledTimes(1);

      const htmlPrimeiroEmail = String(sendMailMock.mock.calls[0][0].html ?? '');
      const codigo1 = htmlPrimeiroEmail.match(/<strong>(\d{6})<\/strong>/)?.[1];
      expect(codigo1).toMatch(/^\d{6}$/);

      // 2º POST seguido para o mesmo CNPJ enquanto o SMTP do 1º ainda não terminou.
      await request(appRealMail.getHttpServer())
        .post('/user')
        .set('X-API-KEY', API_KEY)
        .send({ cgc_cpf: CNPJ_NOVO, password: SENHA_TESTE })
        .expect(200);

      // Libera o SMTP do 1º envio e aguarda conclusão de todos os jobs.
      resolverSmtp1?.();
      await serviceReal.aguardarCadastrosPendentes();

      expect(sendMailMock).toHaveBeenCalledTimes(1);
      expect(mocksReal.prisma.users.create).toHaveBeenCalledTimes(1);
      expect(mocksReal.prisma.users.update).not.toHaveBeenCalled();

      const usuarioSalvo = mocksReal.usuariosDb.get(CNPJ_NOVO);
      expect(usuarioSalvo?.verification_code).toBeTruthy();
      expect(await bcrypt.compare(codigo1!, usuarioSalvo.verification_code)).toBe(true);
    });

    it('Prova (b) 2: 2 POSTs simultâneos do mesmo CNPJ geram apenas 1 gravação e 1 e-mail', async () => {
      const [r1, r2] = await Promise.all([
        request(appRealMail.getHttpServer())
          .post('/user')
          .set('X-API-KEY', API_KEY)
          .send({ cgc_cpf: CNPJ_NOVO, password: SENHA_TESTE }),
        request(appRealMail.getHttpServer())
          .post('/user')
          .set('X-API-KEY', API_KEY)
          .send({ cgc_cpf: CNPJ_NOVO, password: SENHA_TESTE }),
      ]);

      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r1.body.data.detalhes).toBe(USER_UNIFORM_MESSAGE);
      expect(r2.body.data.detalhes).toBe(USER_UNIFORM_MESSAGE);

      await serviceReal.aguardarCadastrosPendentes();

      const totalGravacoes =
        mocksReal.prisma.users.create.mock.calls.length +
        mocksReal.prisma.users.update.mock.calls.length;
      expect(totalGravacoes).toBe(1);
      expect(mocksReal.prisma.users.create).toHaveBeenCalledTimes(1);
      expect(mocksReal.prisma.users.update).not.toHaveBeenCalled();
      expect(sendMailMock).toHaveBeenCalledTimes(1);
    });

    it('Parte B fim a fim: E2 não bloqueia Esqueci a senha (redefinePassword) e redefinePassword não bloqueia E2', async () => {
      // 1. E2 enviado para conta existente (usa escopo 'aviso').
      await request(appRealMail.getHttpServer())
        .post('/user')
        .set('X-API-KEY', API_KEY)
        .send({ cgc_cpf: CNPJ_CONTA_EXISTENTE, password: SENHA_TESTE })
        .expect(200);
      await serviceReal.aguardarCadastrosPendentes();
      expect(sendMailMock).toHaveBeenCalledTimes(1);
      expect(sendMailMock.mock.calls[0][0].subject).toContain('Conta já existente');

      // 2. Logo em seguida, usuário usa "Esqueci a senha" -> NÃO é bloqueado por E2!
      const resRedefine = await request(appRealMail.getHttpServer())
        .post(`/user/password/redefine/${CNPJ_CONTA_EXISTENTE}`)
        .set('X-API-KEY', API_KEY)
        .expect(200);
      expect(resRedefine.body.data.detalhes).toBe(REDEFINE_UNIFORM_MESSAGE);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(sendMailMock).toHaveBeenCalledTimes(2);
      expect(sendMailMock.mock.calls[1][0].subject).toContain('redefinição de senha');

      // 3. No sentido inverso: redefine ('codigo') primeiro em outro CNPJ existente, depois E2 ('aviso') -> NÃO é bloqueado!
      const cnpjOutroExistente = cnpjFicticio('77770001');
      const emailOutroExistente = 'outro-existente@exemplo-ficticio.test';
      mocksReal.usuariosDb.set(cnpjOutroExistente, {
        id: 99n,
        documento: cnpjOutroExistente,
        email: emailOutroExistente,
        password: '$2b$10$hashficticiooutroexistente',
        email_verified_at: new Date(),
      });
      mocksReal.erp.clienteAtivoPorDocumento.mockImplementationOnce(async () =>
        parceiroBase({
          codparc: 9090,
          cgc_cpf: cnpjOutroExistente,
          email: emailOutroExistente,
        }),
      );

      await request(appRealMail.getHttpServer())
        .post(`/user/password/redefine/${cnpjOutroExistente}`)
        .set('X-API-KEY', API_KEY)
        .expect(200);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(sendMailMock).toHaveBeenCalledTimes(3);

      await request(appRealMail.getHttpServer())
        .post('/user')
        .set('X-API-KEY', API_KEY)
        .send({ cgc_cpf: cnpjOutroExistente, password: SENHA_TESTE })
        .expect(200);
      await serviceReal.aguardarCadastrosPendentes();
      expect(sendMailMock).toHaveBeenCalledTimes(4);
      expect(sendMailMock.mock.calls[3][0].subject).toContain('Conta já existente');
    });
  });

  describe('D3 + D8 + C1 (Prova a): medição de tempo em 7 estados x 8 rodadas comparando ERP 0ms vs 3s', () => {
    it(
      'POST /user responde imediatamente nos 7 estados tanto com ERP 0ms quanto com ERP 3000ms (diferença de mediana < 50ms)',
      async () => {
        const timersPendentes: Array<() => void> = [];
        let erpDelayMs = 0;
        let erpConcluidos = 0;

        const origFindParceiro = mocks.erp.clienteAtivoPorDocumento.getMockImplementation()!;
        const origCustomersCreate = mocks.customers.create.getMockImplementation()!;
        const origUsersCreate = mocks.prisma.users.create.getMockImplementation()!;
        const origSendVerification = mocks.mail.sendVerificationCode.getMockImplementation()!;
        const origSendExists = mocks.mail.sendAccountAlreadyExistsNotice.getMockImplementation()!;
        const origSendInUse = mocks.mail.sendEmailAlreadyInUseNotice.getMockImplementation()!;

        const aguardarCancelavel = (ms: number) =>
          new Promise<void>((resolve) => {
            const t = setTimeout(resolve, ms);
            timersPendentes.push(() => {
              clearTimeout(t);
              resolve();
            });
          });

        const liberarTimersPendentes = () => {
          while (timersPendentes.length > 0) {
            timersPendentes.pop()?.();
          }
        };

        try {
          mocks.erp.clienteAtivoPorDocumento.mockImplementation(async (doc: string) => {
            if (erpDelayMs > 0) {
              await aguardarCancelavel(erpDelayMs);
            }
            erpConcluidos++;
            return origFindParceiro(doc);
          });
          mocks.customers.create.mockImplementation(async (dto: any) => {
            if (erpDelayMs > 0) {
              await aguardarCancelavel(erpDelayMs);
            }
            return origCustomersCreate(dto);
          });
          mocks.prisma.users.create.mockImplementation(async (args: any) => {
            return origUsersCreate(args);
          });
          mocks.mail.sendVerificationCode.mockImplementation(async () => {
            if (erpDelayMs > 0) await aguardarCancelavel(400);
            return true;
          });
          mocks.mail.sendAccountAlreadyExistsNotice.mockImplementation(async () => {
            if (erpDelayMs > 0) await aguardarCancelavel(400);
            return true;
          });
          mocks.mail.sendEmailAlreadyInUseNotice.mockImplementation(async () => {
            if (erpDelayMs > 0) await aguardarCancelavel(400);
            return true;
          });

          const cenarios = [
            { chave: 'inexistente', cnpj: CNPJ_INEXISTENTE },
            { chave: 'sem_email', cnpj: CNPJ_SEM_EMAIL },
            { chave: 'novo_cadastro_e1', cnpj: CNPJ_NOVO },
            { chave: 'conta_existente_e2', cnpj: CNPJ_CONTA_EXISTENTE },
            { chave: 'mesmo_email_e3', cnpj: CNPJ_MESMO_EMAIL },
            { chave: 'cooldown', cnpj: CNPJ_COOLDOWN },
            { chave: 'autocadastro', cnpj: CNPJ_AUTOCADASTRO_OK },
          ] as const;

          const RODADAS = 8;

          const medirComDelay = async (delayMs: number) => {
            erpDelayMs = delayMs;
            const tempos: Record<string, number[]> = Object.fromEntries(
              cenarios.map((c) => [c.chave, [] as number[]]),
            );

            for (let r = 0; r < RODADAS; r++) {
              erpConcluidos = 0;
              for (const c of cenarios) {
                const body: Record<string, unknown> = {
                  cgc_cpf: c.cnpj,
                  password: SENHA_TESTE,
                };
                if (c.chave === 'autocadastro') {
                  body.cadastro = {
                    name: 'AUTOPECAS LENTA',
                    document: c.cnpj,
                    person_type: 'J',
                    postal_code: '74000000',
                    email: 'lento@exemplo-ficticio.test',
                  };
                }

                const t0 = performance.now();
                const res = await postUser(body).expect(200);
                const duracao = performance.now() - t0;

                expect(res.body.data.detalhes).toBe(USER_UNIFORM_MESSAGE);
                tempos[c.chave].push(duracao);
              }

              // Com ERP de 3000ms, todos os 7 HTTP 200 responderam antes de qualquer consulta ao ERP terminar.
              if (delayMs >= 3000) {
                expect(erpConcluidos).toBe(0);
              }

              liberarTimersPendentes();
              await userService.aguardarCadastrosPendentes();
              mocks.reservasAtivas.clear();
              mocks.usuariosDb.delete(CNPJ_NOVO);
              mocks.usuariosDb.delete(CNPJ_AUTOCADASTRO_OK);
            }

            return Object.fromEntries(
              Object.entries(tempos).map(([k, v]) => [k, estatisticas(v)]),
            );
          };

          // Warmup HTTP antes das medições.
          await postUser({ cgc_cpf: CNPJ_INEXISTENTE, password: SENHA_TESTE }).expect(200);
          await userService.aguardarCadastrosPendentes();

          const resumo0ms = await medirComDelay(0);
          const resumo3000ms = await medirComDelay(3000);

          const medianas0 = Object.values(resumo0ms).map((r) => r.mediana);
          const medianas3000 = Object.values(resumo3000ms).map((r) => r.mediana);
          const spread0 = Math.max(...medianas0) - Math.min(...medianas0);
          const spread3000 = Math.max(...medianas3000) - Math.min(...medianas3000);
          const piorDiffErp = Math.max(
            ...cenarios.map((c) =>
              Math.abs(resumo3000ms[c.chave].mediana - resumo0ms[c.chave].mediana),
            ),
          );

          // Sem piso de 300ms e sem esperar ERP de 3s: todas as medianas ficam muito abaixo de 80ms.
          for (const c of cenarios) {
            expect(resumo0ms[c.chave].mediana).toBeLessThan(80);
            expect(resumo3000ms[c.chave].mediana).toBeLessThan(80);
          }

          // Estabilidade por MEDIANA (C1): diferença ERP 0ms vs 3s e distância entre os 7 estados bem abaixo de 50ms.
          expect(piorDiffErp).toBeLessThan(50);
          expect(spread0).toBeLessThan(50);
          expect(spread3000).toBeLessThan(50);
        } finally {
          liberarTimersPendentes();
          mocks.erp.clienteAtivoPorDocumento.mockImplementation(origFindParceiro);
          mocks.customers.create.mockImplementation(origCustomersCreate);
          mocks.prisma.users.create.mockImplementation(origUsersCreate);
          mocks.mail.sendVerificationCode.mockImplementation(origSendVerification);
          mocks.mail.sendAccountAlreadyExistsNotice.mockImplementation(origSendExists);
          mocks.mail.sendEmailAlreadyInUseNotice.mockImplementation(origSendInUse);
        }
      },
      30_000,
    );
  });

  describe('Fallback de e-mail e atualização de TGFPAR.EMAIL no ERP', () => {
    const cadastroBase = (cnpj: string, email: string) => ({
      name: 'EMPRESA FICTICIA',
      document: cnpj,
      person_type: 'J',
      postal_code: '74000000',
      email,
    });

    it('mantém TGFPAR.EMAIL direto sem consultar contatos nem atualizar o ERP', async () => {
      await postUser({
        cgc_cpf: CNPJ_NOVO,
        password: SENHA_TESTE,
        cadastro: cadastroBase(CNPJ_NOVO, 'outro-do-form@exemplo-ficticio.test'),
      }).expect(200);
      await userService.aguardarCadastrosPendentes();

      expect(mocks.erp.emailsDeContato).not.toHaveBeenCalled();
      expect(mocks.erp.alterar).not.toHaveBeenCalled();
      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledWith(
        EMAIL_NOVO,
        expect.stringMatching(/^\d{6}$/),
        '1 hora',
        { reserva: expect.objectContaining({ permitido: true, escopo: 'codigo' }) },
      );
    });

    it('usa EMAILNFE (ignorando @socialdistribuidora.com.br) antes de contato/formulário e grava em TGFPAR.EMAIL', async () => {
      const cnpj = cnpjFicticio('20000001');
      mocks.parceirosErp.set(
        cnpj,
        parceiroBase({
          codparc: 9101,
          cgc_cpf: cnpj,
          email: null,
          emailnfe: 'nfe@socialdistribuidora.com.br; loja.nfe@exemplo-ficticio.test',
        }),
      );
      mocks.contatosErp.set(9101, ['contato@exemplo-ficticio.test']);

      await postUser({
        cgc_cpf: cnpj,
        password: SENHA_TESTE,
        cadastro: cadastroBase(cnpj, 'form@exemplo-ficticio.test'),
      }).expect(200);
      await userService.aguardarCadastrosPendentes();

      expect(mocks.erp.emailsDeContato).not.toHaveBeenCalled();
      expect(mocks.prisma.users.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            documento: cnpj,
            email: 'loja.nfe@exemplo-ficticio.test',
          }),
        }),
      );
      expect(mocks.erp.alterar).toHaveBeenCalledTimes(1);
      expect(mocks.erp.alterar).toHaveBeenCalledWith(9101, { email: 'loja.nfe@exemplo-ficticio.test' });
      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledWith(
        'loja.nfe@exemplo-ficticio.test',
        expect.stringMatching(/^\d{6}$/),
        '1 hora',
        { reserva: expect.objectContaining({ permitido: true, escopo: 'codigo' }) },
      );
    });

    it('usa e-mail do contato ativo (TGFCTT) quando EMAIL e EMAILNFE não têm e-mail do cliente e grava em TGFPAR.EMAIL', async () => {
      const cnpj = cnpjFicticio('20000002');
      mocks.parceirosErp.set(
        cnpj,
        parceiroBase({
          codparc: 9102,
          cgc_cpf: cnpj,
          email: null,
          emailnfe: 'nfe@socialdistribuidora.com.br',
        }),
      );
      mocks.contatosErp.set(9102, [
        'interno@socialdistribuidora.com.br',
        'contato.loja@exemplo-ficticio.test',
      ]);

      await postUser({
        cgc_cpf: cnpj,
        password: SENHA_TESTE,
        cadastro: cadastroBase(cnpj, 'form@exemplo-ficticio.test'),
      }).expect(200);
      await userService.aguardarCadastrosPendentes();

      expect(mocks.erp.emailsDeContato).toHaveBeenCalledWith(9102);
      expect(mocks.erp.alterar).toHaveBeenCalledWith(9102, { email: 'contato.loja@exemplo-ficticio.test' });
      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledWith(
        'contato.loja@exemplo-ficticio.test',
        expect.stringMatching(/^\d{6}$/),
        '1 hora',
        { reserva: expect.objectContaining({ permitido: true, escopo: 'codigo' }) },
      );
    });

    it('usa o e-mail enviado no formulário quando o ERP não tem nenhum e-mail e grava em TGFPAR.EMAIL', async () => {
      const cnpj = cnpjFicticio('20000003');
      mocks.parceirosErp.set(
        cnpj,
        parceiroBase({
          codparc: 9103,
          cgc_cpf: cnpj,
          email: null,
          emailnfe: null,
        }),
      );

      await postUser({
        cgc_cpf: cnpj,
        password: SENHA_TESTE,
        cadastro: cadastroBase(cnpj, 'novo.form@exemplo-ficticio.test'),
      }).expect(200);
      await userService.aguardarCadastrosPendentes();

      expect(mocks.erp.emailsDeContato).toHaveBeenCalledWith(9103);
      expect(mocks.prisma.users.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            documento: cnpj,
            email: 'novo.form@exemplo-ficticio.test',
          }),
        }),
      );
      expect(mocks.erp.alterar).toHaveBeenCalledWith(9103, { email: 'novo.form@exemplo-ficticio.test' });
      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledWith(
        'novo.form@exemplo-ficticio.test',
        expect.stringMatching(/^\d{6}$/),
        '1 hora',
        { reserva: expect.objectContaining({ permitido: true, escopo: 'codigo' }) },
      );
    });

    it('não grava no ERP quando o e-mail resolvido por fallback já está em uso em outra conta (E3)', async () => {
      const cnpj = cnpjFicticio('20000004');
      mocks.parceirosErp.set(
        cnpj,
        parceiroBase({
          codparc: 9104,
          cgc_cpf: cnpj,
          email: null,
          emailnfe: EMAIL_COMPARTILHADO,
        }),
      );

      await postUser({ cgc_cpf: cnpj, password: SENHA_TESTE }).expect(200);
      await userService.aguardarCadastrosPendentes();

      expect(mocks.prisma.users.create).not.toHaveBeenCalled();
      expect(mocks.erp.alterar).not.toHaveBeenCalled();
      expect(mocks.mail.sendEmailAlreadyInUseNotice).toHaveBeenCalledWith(
        EMAIL_COMPARTILHADO,
        { reserva: expect.objectContaining({ permitido: true, escopo: 'aviso' }) },
      );
    });

    it('cria a conta e envia o código mesmo se a gravação do e-mail falhar no ERP (loga warn sanitizado)', async () => {
      const cnpj = cnpjFicticio('20000005');
      const emailFallback = 'resiliente@exemplo-ficticio.test';
      mocks.parceirosErp.set(
        cnpj,
        parceiroBase({
          codparc: 9105,
          cgc_cpf: cnpj,
          email: null,
          emailnfe: emailFallback,
        }),
      );
      mocks.erp.alterar.mockRejectedValueOnce(
        new Error(`ORA-20101 trigger rejeitou ${cnpj} ${emailFallback}`),
      );

      await postUser({ cgc_cpf: cnpj, password: SENHA_TESTE }).expect(200);
      await userService.aguardarCadastrosPendentes();

      expect(mocks.prisma.users.create).toHaveBeenCalledTimes(1);
      expect(mocks.mail.sendVerificationCode).toHaveBeenCalledWith(
        emailFallback,
        expect.stringMatching(/^\d{6}$/),
        '1 hora',
        { reserva: expect.objectContaining({ permitido: true, escopo: 'codigo' }) },
      );
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const warnLog = String(warnSpy.mock.calls[0][0]);
      expect(warnLog).toContain('Falha ao atualizar e-mail no ERP');
      expect(warnLog).not.toContain(cnpj);
      expect(warnLog).not.toContain(emailFallback);
    });
  });
});
