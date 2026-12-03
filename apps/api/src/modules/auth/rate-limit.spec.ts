import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginLockoutService } from './login-lockout.service';
import { UserPayloadBuilder } from './user-payload.builder';
import { UserController } from '../user/user.controller';
import { UserService } from '../user/user.service';
import { RegisterScanDetector } from '../user/register-scan-detector.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaService } from '../sankhya/sankhya.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { TokenService } from '../../common/auth/token.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { ClientIpThrottlerGuard } from '../../common/throttle/client-ip-throttler.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';

const API_KEY = 'chave-teste-b2b-15';
const VALID_SESSION_TOKEN = 'token-sessao-valida';
const VALID_CNPJ = '01784496000102';
const VALID_CNPJ_FORMATTED = '01.784.496/0001-02';
const SECOND_CNPJ = '11222333000181';
const VALID_PASSWORD = 'SenhaCorreta123';
const VALID_SELLER = 'VENDEDOR.TESTE';
const SECOND_SELLER = 'VENDEDOR.DOIS';

const ENV_KEYS = [
  'AUTH_LOGIN_THROTTLE_LIMIT',
  'AUTH_LOGIN_THROTTLE_TTL_MS',
  'AUTH_LOGIN_LOCKOUT_MAX_ATTEMPTS',
  'AUTH_LOGIN_LOCKOUT_WINDOW_MS',
  'AUTH_LOGIN_LOCKOUT_DURATION_MS',
  'USER_EXISTS_THROTTLE_LIMIT',
  'USER_EXISTS_THROTTLE_TTL_MS',
  'USER_REGENERATE_THROTTLE_LIMIT',
  'USER_REGENERATE_THROTTLE_TTL_MS',
  'THROTTLE_TRUST_PROXY_HEADERS',
] as const;

describe('Rate limit e bloqueio temporário (B2B-15)', () => {
  let app: INestApplication;
  let lockout: LoginLockoutService;
  let validPasswordHash: string;
  let ipSeq = 1;

  const nextIp = () => `198.51.100.${ipSeq++}`;

  const sankhya = {
    login: jest.fn(async (username: string, password: string) => {
      const normalized = username.trim().toUpperCase();
      if (
        (normalized === VALID_SELLER || normalized === SECOND_SELLER) &&
        password === VALID_PASSWORD
      ) {
        return { session: 'sessao-sankhya', invalidCredentials: false };
      }
      return {
        session: null,
        invalidCredentials: true,
        motivo: 'Usuário ou senha inválidos',
      };
    }),
    liberarLicenca: jest.fn(),
  };

  const sankhyaRepo = {
    findParceiroByDocumento: jest.fn(async () => null),
    findParceiroByCodparc: jest.fn(async () => ({
      codparc: 100,
      codvend: 7,
      nomeparc: 'EMPRESA TESTE',
      razaosocial: 'EMPRESA TESTE LTDA',
      email: 'empresa@teste.com',
    })),
    findFallbackSeller: jest.fn(async () => ({ codvend: 7 })),
    findErpDataBySeller: jest.fn(async () => ({ cgc: '11111111000111' })),
    findVendorErpData: jest.fn(async () => ({ cgc: '11111111000111' })),
    findVendedorDoUsuario: jest.fn(async () => null),
  };

  const prisma = {
    user_integrations: {
      findFirst: jest.fn(async ({ where }: any) => {
        if (
          where?.type === 'company' &&
          (where?.users?.documento === VALID_CNPJ ||
            where?.users?.documento === SECOND_CNPJ)
        ) {
          const isSecond = where.users.documento === SECOND_CNPJ;
          return {
            user_id: isSecond ? 11n : 10n,
            erp_sync_id: isSecond ? '101' : '100',
            seller_code: 7,
            users: {
              id: isSecond ? 11n : 10n,
              name: isSecond ? 'Empresa Dois' : 'Empresa Teste',
              email: isSecond ? 'empresa2@teste.com' : 'empresa@teste.com',
              password: validPasswordHash,
              email_verified_at: new Date('2026-01-01T00:00:00Z'),
              released: true,
            },
          };
        }
        if (
          where?.type === 'vendor' &&
          (where?.erp_username?.equals?.toUpperCase() === VALID_SELLER ||
            where?.erp_username?.equals?.toUpperCase() === SECOND_SELLER)
        ) {
          const isSecond =
            where.erp_username.equals.toUpperCase() === SECOND_SELLER;
          return {
            user_id: isSecond ? 21n : 20n,
            erp_username: isSecond ? SECOND_SELLER : VALID_SELLER,
            erp_sync_id: isSecond ? '201' : '200',
            seller_code: 7,
            meta: { codemp: 1, codtabcalc: 0 },
            users: {
              id: isSecond ? 21n : 20n,
              name: isSecond ? 'Vendedor Dois' : 'Vendedor Teste',
              email: isSecond ? 'vendedor2@teste.com' : 'vendedor@teste.com',
            },
          };
        }
        if (where?.type === 'vendor' && where?.seller_code === 7) {
          return {
            user_id: 20n,
            erp_sync_id: '200',
            seller_code: 7,
            meta: { codemp: 1, codtabcalc: 0 },
          };
        }
        return null;
      }),
    },
    users: {
      findUnique: jest.fn(async ({ where }: any) => {
        const isEmpresa =
          where.id === 10n || where.id === 11n || where.id === 10 || where.id === 11;
        return {
          id: where.id,
          name: isEmpresa ? 'Empresa Teste' : 'Vendedor Teste',
          email: isEmpresa ? 'empresa@teste.com' : 'vendedor@teste.com',
          role: isEmpresa ? 'empresa' : 'vendedor',
          released: true,
          permissions: [],
          user_integrations: isEmpresa
            ? [{ type: 'company', seller_code: 7, erp_sync_id: '100', meta: null }]
            : [{ type: 'vendor', seller_code: 7, erp_sync_id: '200', meta: { codemp: 1 } }],
        };
      }),
    },
  };

  const payloadBuilder = {
    build: jest.fn((args: any) => ({
      codemp: args.codemp,
      codvend: args.codvend,
      nomeusu: args.nomeusuFallback ?? 'USUARIO',
    })),
    titleCase: jest.fn((s: string | null | undefined) => s ?? null),
    formatCustomer: jest.fn(() => ({ id: 100 })),
  };

  const tokens = {
    assinar: jest.fn(async () => 'token-sessao-teste'),
    renovar: jest.fn(async (token: string) =>
      token === VALID_SESSION_TOKEN
        ? { sid: 'sid-rate-limit', userId: 10n, codvend: 7, codemp: 1 }
        : null,
    ),
    dados: jest.fn(async () => ({})),
    encerrar: jest.fn(async () => undefined),
  };

  const userService = {
    exists: jest.fn(async () => true),
    register: jest.fn(async () => 'ok'),
    verifyCode: jest.fn(async () => undefined),
    regenerateCode: jest.fn(async () => undefined),
    redefinePassword: jest.fn(async () => ({ usuario: 1, detalhes: 'ok' })),
    changePassword: jest.fn(async () => undefined),
  };

  function clearThrottleEnv() {
    for (const key of ENV_KEYS) {
      delete process.env[key];
    }
  }

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    clearThrottleEnv();
    validPasswordHash = await bcrypt.hash(VALID_PASSWORD, 4);

    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'default', limit: 12_000, ttl: 60_000 }]),
      ],
      controllers: [AuthController, UserController],
      providers: [
        AuthService,
        LoginLockoutService,
        RegisterScanDetector,
        { provide: UserPayloadBuilder, useValue: payloadBuilder },
        { provide: UserService, useValue: userService },
        { provide: PrismaService, useValue: prisma },
        { provide: SankhyaService, useValue: sankhya },
        { provide: SankhyaRepository, useValue: sankhyaRepo },
        { provide: TokenService, useValue: tokens },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: ClientIpThrottlerGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    lockout = moduleRef.get(LoginLockoutService);
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    clearThrottleEnv();
    await app.close();
  });

  beforeEach(() => {
    clearThrottleEnv();
    lockout.resetAll();
    jest.clearAllMocks();
  });

  const http = () => request(app.getHttpServer());

  describe('POST /api/gateway/login?type=b2b', () => {
    it('retorna 429 com mensagem clara após atingir o limite de tentativas inválidas na janela', async () => {
      const ip = nextIp();

      for (let i = 1; i <= 5; i++) {
        await http()
          .post('/api/gateway/login?type=b2b')
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ip)
          .send({ cgc_cpf: VALID_CNPJ, password: `errada-${i}` })
          .expect(400);
      }

      const blocked = await http()
        .post('/api/gateway/login?type=b2b')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ip)
        .send({ cgc_cpf: VALID_CNPJ, password: 'errada-6' })
        .expect(429);

      expect(blocked.body.show).toBe(true);
      expect(typeof blocked.body.error).toBe('string');
      expect(blocked.body.error).toContain('Muitas tentativas');
    });

    it('(a, b, d) bloqueia (CNPJ X, IP A) na 6ª tentativa, libera IP B no mesmo CNPJ X e login certo de B não limpa o bloqueio de A', async () => {
      // Folga no throttle por IP para comprovar que o 429 vem do LoginLockoutService
      process.env.AUTH_LOGIN_THROTTLE_LIMIT = '20';
      const attackerIp = nextIp();
      const ownerIp = nextIp();

      for (let i = 1; i <= 5; i++) {
        const doc = i % 2 === 0 ? VALID_CNPJ_FORMATTED : VALID_CNPJ;
        await http()
          .post('/api/gateway/login?type=b2b')
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', attackerIp)
          .send({ cgc_cpf: doc, password: `wrong-${i}` })
          .expect(400);
      }

      prisma.user_integrations.findFirst.mockClear();

      // (a) 6ª tentativa de A no CNPJ X recebe 429 do lockout sem bater no banco
      const blockedA = await http()
        .post('/api/gateway/login?type=b2b')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', attackerIp)
        .send({ cgc_cpf: VALID_CNPJ, password: VALID_PASSWORD })
        .expect(429);

      expect(blockedA.body.show).toBe(true);
      expect(blockedA.body.error).toContain('Muitas tentativas de login inválidas');
      expect(prisma.user_integrations.findFirst).not.toHaveBeenCalled();

      // (b) No mesmo instante, IP B com a senha certa no CNPJ X entra normalmente
      const okB = await http()
        .post('/api/gateway/login?type=b2b')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ownerIp)
        .send({ cgc_cpf: VALID_CNPJ, password: VALID_PASSWORD })
        .expect(200);

      expect(okB.body.autorizado).toBe(true);
      expect(okB.body.token).toBe('token-sessao-teste');

      // (d) Login certo de B não limpa o bloqueio de A no CNPJ X
      prisma.user_integrations.findFirst.mockClear();
      const stillBlockedA = await http()
        .post('/api/gateway/login?type=b2b')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', attackerIp)
        .send({ cgc_cpf: VALID_CNPJ, password: VALID_PASSWORD })
        .expect(429);

      expect(stillBlockedA.body.show).toBe(true);
      expect(stillBlockedA.body.error).toContain('Muitas tentativas de login inválidas');
      expect(prisma.user_integrations.findFirst).not.toHaveBeenCalled();
    });

    it('(c) falhas do IP A no CNPJ X não afetam o IP A no CNPJ Y', async () => {
      process.env.AUTH_LOGIN_THROTTLE_LIMIT = '20';
      const ipA = nextIp();

      for (let i = 1; i <= 5; i++) {
        await http()
          .post('/api/gateway/login?type=b2b')
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ipA)
          .send({ cgc_cpf: VALID_CNPJ, password: `wrong-${i}` })
          .expect(400);
      }

      // (X, A) está bloqueado
      await http()
        .post('/api/gateway/login?type=b2b')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ipA)
        .send({ cgc_cpf: VALID_CNPJ, password: VALID_PASSWORD })
        .expect(429);

      // (Y, A) continua livre para autenticar
      const okY = await http()
        .post('/api/gateway/login?type=b2b')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ipA)
        .send({ cgc_cpf: SECOND_CNPJ, password: VALID_PASSWORD })
        .expect(200);

      expect(okY.body.autorizado).toBe(true);
    });

    it('permite login válido dentro do limite e zera o contador de falhas só da chave (identificador, IP)', async () => {
      process.env.AUTH_LOGIN_THROTTLE_LIMIT = '20';
      const ip = nextIp();

      for (let i = 1; i <= 2; i++) {
        await http()
          .post('/api/gateway/login?type=b2b')
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ip)
          .send({ cgc_cpf: VALID_CNPJ, password: `errada-${i}` })
          .expect(400);
      }

      const ok = await http()
        .post('/api/gateway/login?type=b2b')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ip)
        .send({ cgc_cpf: VALID_CNPJ, password: VALID_PASSWORD })
        .expect(200);

      expect(ok.body.autorizado).toBe(true);
      expect(ok.body.token).toBe('token-sessao-teste');

      // Após zerar, precisa de 5 novas falhas para bloquear (4 ainda respondem 400)
      for (let i = 1; i <= 4; i++) {
        await http()
          .post('/api/gateway/login?type=b2b')
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ip)
          .send({ cgc_cpf: VALID_CNPJ, password: `nova-errada-${i}` })
          .expect(400);
      }
    });

    it('(g) libera novas tentativas após a janela e o bloqueio expirarem (limites configuráveis por env)', async () => {
      process.env.AUTH_LOGIN_THROTTLE_LIMIT = '2';
      process.env.AUTH_LOGIN_THROTTLE_TTL_MS = '120';
      process.env.AUTH_LOGIN_LOCKOUT_MAX_ATTEMPTS = '2';
      process.env.AUTH_LOGIN_LOCKOUT_WINDOW_MS = '120';
      process.env.AUTH_LOGIN_LOCKOUT_DURATION_MS = '120';

      const ip = nextIp();

      for (let i = 1; i <= 2; i++) {
        await http()
          .post('/api/gateway/login?type=b2b')
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ip)
          .send({ cgc_cpf: VALID_CNPJ, password: `errada-${i}` })
          .expect(400);
      }

      await http()
        .post('/api/gateway/login?type=b2b')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ip)
        .send({ cgc_cpf: VALID_CNPJ, password: VALID_PASSWORD })
        .expect(429);

      // Outro IP entra normalmente mesmo durante o bloqueio do primeiro IP
      const otherIpOk = await http()
        .post('/api/gateway/login?type=b2b')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp())
        .send({ cgc_cpf: VALID_CNPJ, password: VALID_PASSWORD })
        .expect(200);
      expect(otherIpOk.body.autorizado).toBe(true);

      await new Promise((resolve) => setTimeout(resolve, 160));

      const ok = await http()
        .post('/api/gateway/login?type=b2b')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ip)
        .send({ cgc_cpf: VALID_CNPJ, password: VALID_PASSWORD })
        .expect(200);

      expect(ok.body.autorizado).toBe(true);
    });

    it('sem headers de proxy usa o fallback req.ip/socket do resolveClientIp sem misturar com outro IP', async () => {
      process.env.AUTH_LOGIN_THROTTLE_LIMIT = '20';
      process.env.AUTH_LOGIN_LOCKOUT_MAX_ATTEMPTS = '2';

      // 2 falhas sem CF-Connecting-IP / X-Forwarded-For (usa socket/req.ip de loopback)
      for (let i = 1; i <= 2; i++) {
        await http()
          .post('/api/gateway/login?type=b2b')
          .set('X-API-KEY', API_KEY)
          .send({ cgc_cpf: VALID_CNPJ, password: `wrong-${i}` })
          .expect(400);
      }

      // Loopback está bloqueado
      await http()
        .post('/api/gateway/login?type=b2b')
        .set('X-API-KEY', API_KEY)
        .send({ cgc_cpf: VALID_CNPJ, password: VALID_PASSWORD })
        .expect(429);

      // Outro IP resolvido via CF-Connecting-IP continua livre
      const ok = await http()
        .post('/api/gateway/login?type=b2b')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', nextIp())
        .send({ cgc_cpf: VALID_CNPJ, password: VALID_PASSWORD })
        .expect(200);

      expect(ok.body.autorizado).toBe(true);
    });
  });

  describe('POST /api/gateway/login?type=seller', () => {
    it('retorna 429 após atingir o limite de tentativas inválidas na janela', async () => {
      const ip = nextIp();

      for (let i = 1; i <= 5; i++) {
        await http()
          .post('/api/gateway/login?type=seller')
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ip)
          .send({ username: VALID_SELLER, password: `errada-${i}` })
          .expect(400);
      }

      const blocked = await http()
        .post('/api/gateway/login?type=seller')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ip)
        .send({ username: VALID_SELLER, password: 'errada-6' })
        .expect(429);

      expect(blocked.body.show).toBe(true);
      expect(blocked.body.error).toContain('Muitas tentativas');
    });

    it('(a, b, d, e) bloqueia (seller X, IP A) alternando caixa, libera IP B no mesmo seller e login certo de B não limpa o bloqueio de A', async () => {
      process.env.AUTH_LOGIN_THROTTLE_LIMIT = '20';
      const attackerIp = nextIp();
      const ownerIp = nextIp();

      for (let i = 1; i <= 5; i++) {
        const user = i % 2 === 0 ? VALID_SELLER.toLowerCase() : VALID_SELLER;
        await http()
          .post('/api/gateway/login?type=seller')
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', attackerIp)
          .send({ username: user, password: `wrong-${i}` })
          .expect(400);
      }

      sankhya.login.mockClear();

      // (a) 6ª tentativa de A no seller X dá 429 sem chamar o Sankhya
      const blockedA = await http()
        .post('/api/gateway/login?type=seller')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', attackerIp)
        .send({ username: VALID_SELLER, password: VALID_PASSWORD })
        .expect(429);

      expect(blockedA.body.show).toBe(true);
      expect(blockedA.body.error).toContain('Muitas tentativas de login inválidas');
      expect(sankhya.login).not.toHaveBeenCalled();

      // (b) No mesmo instante, IP B entra normalmente no mesmo seller X
      const okB = await http()
        .post('/api/gateway/login?type=seller')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ownerIp)
        .send({ username: VALID_SELLER, password: VALID_PASSWORD })
        .expect(200);

      expect(okB.body.autorizado).toBe(true);

      // (d) Login certo de B não limpa o bloqueio de A no seller X
      sankhya.login.mockClear();
      const stillBlockedA = await http()
        .post('/api/gateway/login?type=seller')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', attackerIp)
        .send({ username: VALID_SELLER, password: VALID_PASSWORD })
        .expect(429);

      expect(stillBlockedA.body.show).toBe(true);
      expect(stillBlockedA.body.error).toContain('Muitas tentativas de login inválidas');
      expect(sankhya.login).not.toHaveBeenCalled();
    });

    it('(c, e) falhas do IP A no seller X não afetam o IP A no seller Y', async () => {
      process.env.AUTH_LOGIN_THROTTLE_LIMIT = '20';
      const ipA = nextIp();

      for (let i = 1; i <= 5; i++) {
        await http()
          .post('/api/gateway/login?type=seller')
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ipA)
          .send({ username: VALID_SELLER, password: `wrong-${i}` })
          .expect(400);
      }

      await http()
        .post('/api/gateway/login?type=seller')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ipA)
        .send({ username: VALID_SELLER, password: VALID_PASSWORD })
        .expect(429);

      const okY = await http()
        .post('/api/gateway/login?type=seller')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ipA)
        .send({ username: SECOND_SELLER, password: VALID_PASSWORD })
        .expect(200);

      expect(okY.body.autorizado).toBe(true);
    });

    it('(g, e) libera o seller no IP bloqueado após expiração da janela/bloqueio', async () => {
      process.env.AUTH_LOGIN_THROTTLE_LIMIT = '20';
      process.env.AUTH_LOGIN_LOCKOUT_MAX_ATTEMPTS = '2';
      process.env.AUTH_LOGIN_LOCKOUT_WINDOW_MS = '120';
      process.env.AUTH_LOGIN_LOCKOUT_DURATION_MS = '120';

      const ip = nextIp();

      for (let i = 1; i <= 2; i++) {
        await http()
          .post('/api/gateway/login?type=seller')
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ip)
          .send({ username: VALID_SELLER, password: `errada-${i}` })
          .expect(400);
      }

      await http()
        .post('/api/gateway/login?type=seller')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ip)
        .send({ username: VALID_SELLER, password: VALID_PASSWORD })
        .expect(429);

      await new Promise((resolve) => setTimeout(resolve, 160));

      const ok = await http()
        .post('/api/gateway/login?type=seller')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ip)
        .send({ username: VALID_SELLER, password: VALID_PASSWORD })
        .expect(200);

      expect(ok.body.autorizado).toBe(true);
    });

    it('não bloqueia outro cliente (outro IP e outro identificador) quando um cliente atinge o limite', async () => {
      const attackerIp = nextIp();
      const legitIp = nextIp();

      for (let i = 1; i <= 5; i++) {
        await http()
          .post('/api/gateway/login?type=seller')
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', attackerIp)
          .send({ username: 'ATACANTE', password: `wrong-${i}` })
          .expect(400);
      }

      await http()
        .post('/api/gateway/login?type=seller')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', attackerIp)
        .send({ username: 'ATACANTE', password: 'wrong-6' })
        .expect(429);

      const ok = await http()
        .post('/api/gateway/login?type=seller')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', legitIp)
        .send({ username: VALID_SELLER, password: VALID_PASSWORD })
        .expect(200);

      expect(ok.body.autorizado).toBe(true);
    });
  });

  describe('Rotas de /api/user', () => {
    it('GET /api/user/exists/:cpfCnpj com sessão válida retorna 200 até o limite (5/min) e 429 na 6ª do mesmo IP', async () => {
      const ip = nextIp();

      for (let i = 1; i <= 5; i++) {
        await http()
          .get(`/api/user/exists/${VALID_CNPJ}`)
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ip)
          .set('Authorization', `Bearer ${VALID_SESSION_TOKEN}`)
          .expect(200);
      }

      const blocked = await http()
        .get(`/api/user/exists/${VALID_CNPJ}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ip)
        .set('Authorization', `Bearer ${VALID_SESSION_TOKEN}`)
        .expect(429);

      expect(blocked.body.show).toBe(true);
      expect(blocked.body.error).toContain('Muitas tentativas');
    });

    it('GET /api/user/exists/:cpfCnpj sem token retorna 401 nas 5 primeiras e 429 na 6ª pelo balde de IP (throttle roda antes da sessão)', async () => {
      const ip = nextIp();

      for (let i = 1; i <= 5; i++) {
        await http()
          .get(`/api/user/exists/${VALID_CNPJ}`)
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ip)
          .expect(401);
      }

      const blocked = await http()
        .get(`/api/user/exists/${VALID_CNPJ}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ip)
        .expect(429);

      expect(blocked.body.show).toBe(true);
      expect(blocked.body.error).toContain('Muitas tentativas');
      expect(userService.exists).not.toHaveBeenCalled();
    });

    it('PUT /api/user/regenerate/:cpfCnpj retorna 429 ao ultrapassar o limite padrão (3/min)', async () => {
      const ip = nextIp();

      for (let i = 1; i <= 3; i++) {
        await http()
          .put(`/api/user/regenerate/${VALID_CNPJ}`)
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ip)
          .expect(200);
      }

      const blocked = await http()
        .put(`/api/user/regenerate/${VALID_CNPJ}`)
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ip)
        .expect(429);

      expect(blocked.body.show).toBe(true);
      expect(blocked.body.error).toContain('Muitas tentativas');
    });

    it('PUT /api/user/verify mantém o comportamento atual da homolog (5 tentativas por 60s, 6ª retorna 429)', async () => {
      expect(
        Reflect.getMetadata('THROTTLER:LIMITdefault', UserController.prototype.verify),
      ).toBe(5);
      expect(
        Reflect.getMetadata('THROTTLER:TTLdefault', UserController.prototype.verify),
      ).toBe(60_000);

      const ip = nextIp();

      for (let i = 1; i <= 5; i++) {
        await http()
          .put('/api/user/verify')
          .set('X-API-KEY', API_KEY)
          .set('CF-Connecting-IP', ip)
          .send({ cgc_cpf: VALID_CNPJ, code: '123456' })
          .expect(200);
      }

      const blocked = await http()
        .put('/api/user/verify')
        .set('X-API-KEY', API_KEY)
        .set('CF-Connecting-IP', ip)
        .send({ cgc_cpf: VALID_CNPJ, code: '123456' })
        .expect(429);

      expect(blocked.body.show).toBe(true);
      expect(blocked.body.error).toContain('Muitas tentativas');
    });
  });
});
