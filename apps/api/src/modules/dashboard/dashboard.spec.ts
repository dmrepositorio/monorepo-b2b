import { MetasErpService } from './metas-erp.service';
import 'reflect-metadata';
import {
  BadRequestException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { MovimentoVendedor, PainelErpService } from './painel-erp.service';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { AcessoService } from '../../common/auth/acesso.service';
import { TokenService } from '../../common/auth/token.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PERMISSOES } from '../admin/permissions.catalog';
import { CheckinStore } from '../checkin/checkin.store';

const API_KEY = 'chave-de-teste';
const TOKEN_VENDEDOR = 'token-vendedor-414';
const TOKEN_VENDEDOR_SEM_PERMISSAO = 'token-vendedor-sem-perm';
const TOKEN_VENDEDOR_SEM_CODVEND = 'token-vendedor-sem-codvend';
const TOKEN_EMPRESA = 'token-empresa';
const TOKEN_GESTOR = 'token-gestor';

type Mov = MovimentoVendedor;
const MOV_ZERO: Mov = {
  lido_em: Date.parse('2026-12-02T15:00:00-03:00'),
  venda_mes: 0,
  venda_dia: 0,
  devolucao_mes: 0,
  pedidos_faturar: 0,
  pedidos_hoje: 0,
  pedidos_hoje_valor: 0,
  pedidos_mes: 0,
  pedidos_mes_valor: 0,
};

const MOV_MES_CORRENTE: Mov = {
  lido_em: Date.parse('2026-12-02T15:00:00-03:00'),
  venda_mes: 40000,
  venda_dia: 4500,
  devolucao_mes: 2000,
  pedidos_faturar: 10000,
  pedidos_hoje: 3,
  pedidos_hoje_valor: 6200,
  pedidos_mes: 12,
  pedidos_mes_valor: 54000,
};

const MOV_MES_PASSADO: Mov = {
  ...MOV_ZERO,
  venda_mes: 75000,
  devolucao_mes: 3000,
  pedidos_mes: 28,
  pedidos_mes_valor: 82000,
};

describe('GET /dashboard/seller — filtro por mês (B2B-13) e isolamento por vendedor', () => {
  let app: INestApplication;

  let metaCadastrada: number | null = 100000;
  let movimento: Mov = MOV_MES_CORRENTE;
  let respostaCheckups: { codparc: number; nomeparc: string | null }[] = [
    { codparc: 100, nomeparc: 'AUTO PECAS CENTRO' },
  ];
  let ultimosCheckins: { codparc: number; _max: { registrado_em: Date | null } }[] = [];

  const sqlProibido = {
    query: jest.fn(async () => {
      throw new Error('SQL antigo não deveria ser usado');
    }),
    queryFirst: jest.fn(async () => {
      throw new Error('SQL antigo não deveria ser usado');
    }),
  };

  const erp = {
    movimentoVendedor: jest.fn(async () => movimento),
    resumoCliente: jest.fn(),
    /** TGFMET: null quando o vendedor não tem linha com PREVREC > 0. */
    metaVendedor: jest.fn(async () => metaCadastrada),
    metasDoMes: jest.fn(async () => [
      { codvend: 9, valor: 330000, editavel: true },
      { codvend: 414, valor: 100000, editavel: false },
    ]),
    esquecerMetas: jest.fn(),
  };
  const metasErp = {
    gravar: jest.fn(async (codvend: number, _p: unknown, m: { valor: number }) => ({
      codvend,
      valor: m.valor,
      editavel: true,
    })),
  };
  const clientesErp = {
    daCarteira: jest.fn(async () => true),
    endereco: jest.fn(async (codparc: number) => ({ codparc })),
    pedido: jest.fn(async () => null),
    carteiraAtiva: jest.fn(async function* () {
      yield respostaCheckups;
    }),
  };

  const prisma = {
    checkins: {
      groupBy: jest.fn(async () => ultimosCheckins),
    },
    users: {
      findUnique: jest.fn(async ({ where }: { where: { id: bigint } }) => {
        if (where.id === 1n) {
          return {
            id: 1n,
            name: 'Beneval Silva',
            email: 'beneval@exemplo.com',
            role: 'vendedor',
            released: true,
            permissions: [{ permission: PERMISSOES.DASHBOARD_VER }],
            user_integrations: [{ type: 'vendor', seller_code: 414 }],
          };
        }
        if (where.id === 2n) {
          return {
            id: 2n,
            name: 'Cliente PJ',
            email: 'cliente@exemplo.com',
            role: 'empresa',
            released: true,
            permissions: [{ permission: PERMISSOES.DASHBOARD_VER }],
            user_integrations: [{ type: 'company', erp_sync_id: '777', seller_code: 414 }],
          };
        }
        if (where.id === 3n) {
          return {
            id: 3n,
            name: 'Vendedor Sem Permissao',
            email: 'semperm@exemplo.com',
            role: 'vendedor',
            released: true,
            permissions: [],
            user_integrations: [{ type: 'vendor', seller_code: 414 }],
          };
        }
        if (where.id === 5n) {
          return {
            id: 5n,
            name: 'Gestor',
            email: 'gestor@exemplo.com',
            role: 'admin',
            released: true,
            permissions: [{ permission: PERMISSOES.ADMIN_USUARIOS_VER }],
            user_integrations: [],
          };
        }
        if (where.id === 4n) {
          return {
            id: 4n,
            name: 'Conta Sem Vendedor',
            email: 'semcodvend@exemplo.com',
            role: 'vendedor',
            released: true,
            permissions: [{ permission: PERMISSOES.DASHBOARD_VER }],
            user_integrations: [],
          };
        }
        return null;
      }),
    },
    visits: {
      count: jest.fn(async () => 4),
      findMany: jest.fn(async () => [
        {
          id: 10n,
          seller_code: 414,
          customer_name: 'Oficina Modelo',
          scheduled_at: new Date('2026-12-03T14:00:00-03:00'),
          status: 'scheduled',
        },
      ]),
    },
  };

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      if (token === TOKEN_VENDEDOR) {
        return { sid: 'sid-vend', userId: 1n, codvend: 414 };
      }
      if (token === TOKEN_EMPRESA) {
        return { sid: 'sid-emp', userId: 2n, codvend: 414 };
      }
      if (token === TOKEN_VENDEDOR_SEM_PERMISSAO) {
        return { sid: 'sid-sem-perm', userId: 3n, codvend: 414 };
      }
      if (token === TOKEN_GESTOR) {
        return { sid: 'sid-gestor', userId: 5n, codvend: null };
      }
      if (token === TOKEN_VENDEDOR_SEM_CODVEND) {
        return { sid: 'sid-sem-codvend', userId: 4n, codvend: null };
      }
      return null;
    }),
  };

  const fixarData = (iso: string) => {
    jest.useFakeTimers({
      now: new Date(iso),
      doNotFake: [
        'nextTick',
        'setImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
      ],
    });
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;

    const modulo = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        DashboardService,
        CheckinStore,
        AcessoService,
        { provide: MetasErpService, useValue: metasErp },
        { provide: PainelErpService, useValue: erp },
        { provide: ClientesErpService, useValue: clientesErp },
        { provide: TokenService, useValue: tokens },
        { provide: PrismaService, useValue: prisma },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    app = modulo.createNestApplication({ logger: false });
    // Mesma configuração de ValidationPipe de main.ts para garantir 400 (e não 412) em mes inválido.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
        exceptionFactory: (validationErrors) => {
          const formatted: Record<string, string[]> = {};
          for (const err of validationErrors) {
            const constraints = err.constraints ? Object.values(err.constraints) : [];
            if (constraints.length > 0) {
              formatted[err.property] = constraints;
            } else if (!(err.property in formatted)) {
              formatted[err.property] = ['Parâmetro inválido.'];
            }
          }
          return new BadRequestException(formatted);
        },
      }),
    );
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    jest.useRealTimers();
    await app.close();
  });

  beforeEach(() => {
    fixarData('2026-12-02T15:00:00-03:00');
    metaCadastrada = 100000;
    movimento = MOV_MES_CORRENTE;
    respostaCheckups = [{ codparc: 100, nomeparc: 'AUTO PECAS CENTRO' }];
    ultimosCheckins = [];
    prisma.checkins.groupBy.mockClear();
    erp.metaVendedor.mockClear();
    erp.metasDoMes.mockClear();
    erp.movimentoVendedor.mockClear();
    erp.resumoCliente.mockReset();
    clientesErp.carteiraAtiva.mockClear();
    prisma.visits.count.mockClear().mockResolvedValue(4);
    prisma.visits.findMany.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
    // Nada do painel pode ir ao SQL antigo (DbExplorer/JSESSIONID).
    expect(sqlProibido.query).not.toHaveBeenCalled();
    expect(sqlProibido.queryFirst).not.toHaveBeenCalled();
  });

  const get = (path: string, token: string | null = TOKEN_VENDEDOR) => {
    const req = request(app.getHttpServer()).get(path).set('X-API-KEY', API_KEY);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  describe('GET /dashboard/metas (metas do mês)', () => {
    it('lista a meta de cada vendedor no mês, lida do ERP', async () => {
      const res = await get('/dashboard/metas?mes=2025-06', TOKEN_GESTOR).expect(200);
      expect(erp.metasDoMes).toHaveBeenCalledWith({ ano: 2025, mes: 6 });
      expect(res.body.data).toEqual([
        { codvend: 9, mes: '2025-06', valor: 330000, editavel: true },
        { codvend: 414, mes: '2025-06', valor: 100000, editavel: false },
      ]);
    });

    it('exige admin.usuarios.ver: vendedor só com dashboard.ver recebe 403', async () => {
      await get('/dashboard/metas?mes=2025-06', TOKEN_VENDEDOR).expect(403);
      expect(erp.metasDoMes).not.toHaveBeenCalled();
    });

    it.each(['', '?mes=2025-13', '?mes=junho'])('mês ausente ou inválido (%s) dá 400', async (q) => {
      await get(`/dashboard/metas${q}`, TOKEN_GESTOR).expect(400);
      expect(erp.metasDoMes).not.toHaveBeenCalled();
    });

    const put = (token: string, corpo: object, mes = '2025-06') =>
      request(app.getHttpServer())
        .put(`/dashboard/metas/414/${mes}`)
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${token}`)
        .send(corpo);

    it('grava a meta no ERP com quem mudou e limpa o cache', async () => {
      const res = await put(TOKEN_GESTOR, { valor: 1500.5, anterior: 0 }).expect(200);
      expect(metasErp.gravar).toHaveBeenCalledWith(
        414,
        { ano: 2025, mes: 6 },
        { valor: 1500.5, anterior: 0 },
        { id: 5, nome: 'Gestor' },
      );
      expect(res.body.data).toEqual({ codvend: 414, mes: '2025-06', valor: 1500.5, editavel: true });
      expect(erp.esquecerMetas).toHaveBeenCalled();
    });

    it('recusa vendedor sem permissão, valor inválido e mês inválido', async () => {
      metasErp.gravar.mockClear();
      await put(TOKEN_VENDEDOR, { valor: 1, anterior: 0 }).expect(403);
      for (const corpo of [{ valor: -1, anterior: 0 }, { valor: 1.234, anterior: 0 }, { valor: 1 }]) {
        const r = await put(TOKEN_GESTOR, corpo);
        expect([400, 412, 422]).toContain(r.status);
      }
      await put(TOKEN_GESTOR, { valor: 1, anterior: 0 }, '2025-13').expect(400);
      expect(metasErp.gravar).not.toHaveBeenCalled();
    });
  });

  describe('GET /dashboard/company (painel da empresa)', () => {
    it('resumo e últimos pedidos do ERP, sempre da empresa da sessão', async () => {
      erp.resumoCliente.mockResolvedValueOnce({
        comprado_mes: 1234.567,
        pedidos_mes: 3,
        pedidos_abertos: 1,
        valor_aberto: 99.999,
        limite_credito: 5000,
        ultima_compra: '2026-12-01',
        ultimos: [{ nunota: 55, dtneg: '2026-12-01', vlrnota: 99.99, statusnota: 'A' }],
      });

      // customer_id de outro cliente é ignorado: vale o da sessão (777).
      const res = await get('/dashboard/company?customer_id=1', TOKEN_EMPRESA).expect(200);

      expect(erp.resumoCliente).toHaveBeenCalledWith(777, '2026-12-02');
      expect(res.body.data).toEqual({
        comprado_mes: 1234.57,
        pedidos_mes: 3,
        pedidos_abertos: 1,
        valor_aberto: 100,
        limite_credito: 5000,
        tem_limite: true,
        ultima_compra: '2026-12-01',
        ultimos_pedidos: [{ nunota: 55, dtneg: '2026-12-01', valor: 99.99, status: 'A' }],
      });
    });
  });

  describe('checkups pendentes (check-ins do B2B)', () => {
    it('lista quem está sem check-in há mais de 30 dias ou nunca teve, o mais esquecido primeiro', async () => {
      respostaCheckups = [
        { codparc: 100, nomeparc: 'RECENTE' },
        { codparc: 200, nomeparc: 'ANTIGO' },
        { codparc: 300, nomeparc: 'NUNCA' },
        { codparc: 400, nomeparc: 'MAIS ANTIGO' },
      ];
      ultimosCheckins = [
        { codparc: 100, _max: { registrado_em: new Date('2026-11-25T12:00:00-03:00') } },
        { codparc: 200, _max: { registrado_em: new Date('2026-10-01T12:00:00-03:00') } },
        { codparc: 400, _max: { registrado_em: new Date('2026-08-01T12:00:00-03:00') } },
      ];

      const res = await get('/dashboard/seller?seller_id=414').expect(200);

      expect(res.body.data.checkups_pendentes.map((c: any) => c.title)).toEqual([
        'NUNCA',
        'MAIS ANTIGO',
        'ANTIGO',
      ]);
      expect(prisma.checkins.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ by: ['codparc'], where: { codvend: 414 } }),
      );
      // A carteira vem do ERP pela API Gateway; os check-ins, do B2B.
      expect(clientesErp.carteiraAtiva).toHaveBeenCalledWith(414);
    });
  });

  describe('sem parâmetro mes (compatibilidade com o app instalado)', () => {
    it('retorna o mês corrente no formato idêntico ao de hoje', async () => {
      const res = await get('/dashboard/seller?seller_id=414').expect(200);

      expect(res.body).toEqual({
        status: 'success',
        data: {
          visitas_agendadas: 4,
          meta: {
            tem_meta: true,
            meta_mes: 100000,
            realizado_mes: 48000,
            percentual: 48,
            falta: 52000,
            // (100000 - 40000) / 21 dias úteis de 03/12 a 31/12.
            meta_dia: 2857.14,
            venda_dia: 4500,
            dias_restantes: 21,
            venda_mes: 40000,
            pedidos_faturar: 10000,
            devolucao_mes: 2000,
            excedente_mes: null,
            datamov: '2026-12-02',
            atualizado_em: '2026-12-02T15:00:00',
            pedidos_hoje: 3,
            pedidos_hoje_valor: 6200,
            pedidos_mes: 12,
            pedidos_mes_valor: 54000,
          },
          checkups_pendentes: [
            {
              codparc: 100,
              title: 'AUTO PECAS CENTRO',
              subtitle: 'Sem check-in registrado',
            },
          ],
          followups_pendentes: [
            {
              visit_id: 10,
              title: 'Oficina Modelo',
              subtitle: 'Amanhã · 14:00',
            },
          ],
        },
      });

      expect(erp.movimentoVendedor).toHaveBeenCalledWith(
        414,
        { ano: 2026, mes: 12 },
        '2026-12-02',
      );
      expect(erp.metaVendedor).toHaveBeenCalledWith(414, { ano: 2026, mes: 12 });
      expect(prisma.visits.count).toHaveBeenCalledWith({
        where: {
          seller_code: 414,
          status: 'scheduled',
          scheduled_at: { gte: expect.any(Date) },
        },
      });
    });

    it('quando mes é igual ao mês corrente, mantém o mesmo comportamento ao vivo', async () => {
      const res = await get('/dashboard/seller?seller_id=414&mes=2026-12').expect(200);

      expect(res.body.data.meta.realizado_mes).toBe(48000);
      expect(res.body.data.checkups_pendentes).toHaveLength(1);
      expect(res.body.data.followups_pendentes).toHaveLength(1);
      expect(erp.movimentoVendedor).toHaveBeenCalledWith(414, { ano: 2026, mes: 12 }, '2026-12-02');
    });
  });

  describe('com parâmetro mes válido (meses fechados dentro dos últimos 12)', () => {
    it('filtra meta, vendas, devoluções, excedente, pedidos e visitas apenas para o mês escolhido', async () => {
      metaCadastrada = 90000;
      movimento = MOV_MES_PASSADO;
      prisma.visits.count.mockResolvedValueOnce(7);

      const res = await get('/dashboard/seller?seller_id=414&mes=2026-11').expect(200);

      expect(res.body).toEqual({
        status: 'success',
        data: {
          visitas_agendadas: 7,
          meta: {
            tem_meta: true,
            meta_mes: 90000,
            realizado_mes: 72000,
            percentual: 80,
            falta: 18000,
            meta_dia: 0,
            venda_dia: 0,
            dias_restantes: 0,
            venda_mes: 75000,
            pedidos_faturar: 0,
            devolucao_mes: 3000,
            excedente_mes: null,
            datamov: '2026-11-30',
            atualizado_em: '2026-12-02T15:00:00',
            pedidos_hoje: 0,
            pedidos_hoje_valor: 0,
            pedidos_mes: 28,
            pedidos_mes_valor: 82000,
          },
          checkups_pendentes: [],
          followups_pendentes: [],
        },
      });

      // Mês fechado: sem "hoje" (sem venda do dia nem fila a faturar).
      expect(erp.movimentoVendedor).toHaveBeenCalledWith(414, { ano: 2026, mes: 11 }, undefined);
      expect(erp.metaVendedor).toHaveBeenCalledWith(414, { ano: 2026, mes: 11 });

      // Não consulta checkups nem follow-ups correntes em mês fechado.
      expect(clientesErp.carteiraAtiva).not.toHaveBeenCalled();
      expect(prisma.visits.findMany).not.toHaveBeenCalled();

      // Visitas filtradas na janela do mês em Brasília (UTC-3).
      expect(prisma.visits.count).toHaveBeenCalledWith({
        where: {
          seller_code: 414,
          status: { in: ['scheduled', 'done'] },
          scheduled_at: {
            gte: new Date('2026-11-01T00:00:00-03:00'),
            lt: new Date('2026-12-01T00:00:00-03:00'),
          },
        },
      });
    });

    it('aceita exatamente o limite inferior de 11 meses anteriores (cruzando virada de ano)', async () => {
      fixarData('2026-03-15T10:00:00-03:00');
      metaCadastrada = 90000;
      movimento = MOV_MES_PASSADO;

      const res = await get('/dashboard/seller?seller_id=414&mes=2025-04').expect(200);

      expect(res.body.status).toBe('success');
      expect(res.body.data.meta.tem_meta).toBe(true);
      expect(res.body.data.meta.datamov).toBe('2025-04-30');
      expect(erp.movimentoVendedor).toHaveBeenCalledWith(414, { ano: 2025, mes: 4 }, undefined);
    });

    it('aceita 2026-01 quando o mês corrente é 2026-12 (12º mês da janela)', async () => {
      movimento = MOV_MES_PASSADO;

      const res = await get('/dashboard/seller?seller_id=414&mes=2026-01').expect(200);
      expect(res.body.status).toBe('success');
    });
  });

  describe('mês sem dados (estado vazio sem erro)', () => {
    it('retorna tem_meta=false e meta_mes/realizado_mes nulos sem meta nem movimento no mês', async () => {
      metaCadastrada = null;
      movimento = MOV_ZERO;
      prisma.visits.count.mockResolvedValueOnce(0);

      const res = await get('/dashboard/seller?seller_id=414&mes=2026-02').expect(200);

      expect(res.body).toEqual({
        status: 'success',
        data: {
          visitas_agendadas: 0,
          meta: {
            tem_meta: false,
            meta_mes: null,
            realizado_mes: null,
          },
          checkups_pendentes: [],
          followups_pendentes: [],
        },
      });
    });

    it('retorna estado vazio (tem_meta=false) quando o mês fechado vem todo zerado', async () => {
      metaCadastrada = 0;
      movimento = MOV_ZERO;
      prisma.visits.count.mockResolvedValueOnce(0);

      const res = await get('/dashboard/seller?seller_id=414&mes=2026-02').expect(200);

      expect(res.body.data).toEqual({
        visitas_agendadas: 0,
        meta: {
          tem_meta: false,
          meta_mes: null,
          realizado_mes: null,
        },
        checkups_pendentes: [],
        followups_pendentes: [],
      });
    });

    it('preserva vendas e pedidos de mês passado quando há movimento mas sem meta cadastrada', async () => {
      metaCadastrada = null;
      movimento = { ...MOV_ZERO, venda_mes: 15000, pedidos_mes: 4, pedidos_mes_valor: 16500 };

      const res = await get('/dashboard/seller?seller_id=414&mes=2026-02').expect(200);

      expect(res.body.data.meta).toMatchObject({
        tem_meta: false,
        meta_mes: 0,
        realizado_mes: 15000,
        percentual: null,
        falta: null,
        venda_mes: 15000,
        pedidos_mes: 4,
        pedidos_mes_valor: 16500,
      });
    });
  });

  describe('validação de mes inválido ou fora dos últimos 12 meses (400)', () => {
    it.each([
      ['formato livre', 'novembro'],
      ['mês com 1 dígito', '2026-1'],
      ['mês 13', '2026-13'],
      ['mês 00', '2026-00'],
      ['com barra', '2026/11'],
      ['com dia', '2026-11-01'],
      ['string vazia', ''],
    ])('rejeita formato inválido (%s) com HTTP 400 e mensagem clara', async (_caso, valor) => {
      const res = await get(
        `/dashboard/seller?seller_id=414&mes=${encodeURIComponent(valor)}`,
      ).expect(400);

      expect(res.body.status).toBe('bad_request');
      expect(typeof res.body.error).toBe('string');
      expect(res.body.error).toContain('AAAA-MM');
      expect(erp.movimentoVendedor).not.toHaveBeenCalled();
    });

    it('rejeita parâmetro mes repetido (array) com HTTP 400', async () => {
      const res = await get(
        '/dashboard/seller?seller_id=414&mes=2026-11&mes=2026-10',
      ).expect(400);

      expect(res.body.status).toBe('bad_request');
      expect(erp.movimentoVendedor).not.toHaveBeenCalled();
    });

    it('rejeita mês anterior aos últimos 12 meses (12 meses atrás) com HTTP 400', async () => {
      const res = await get('/dashboard/seller?seller_id=414&mes=2025-12').expect(400);

      expect(res.body.status).toBe('bad_request');
      expect(res.body.error).toContain('2026-01');
      expect(res.body.error).toContain('2026-12');
      expect(erp.movimentoVendedor).not.toHaveBeenCalled();
    });

    it('rejeita mês futuro com HTTP 400', async () => {
      const res = await get('/dashboard/seller?seller_id=414&mes=2027-01').expect(400);

      expect(res.body.status).toBe('bad_request');
      expect(res.body.error).toContain('últimos 12 meses');
      expect(erp.movimentoVendedor).not.toHaveBeenCalled();
    });

    it('respeita o fuso de Brasília na virada de mês (2026-12-01T01:30Z ainda é 2026-11 em Brasília)', async () => {
      fixarData('2026-12-01T01:30:00Z'); // 2026-11-30 22:30 BRT

      // 2026-12 ainda é futuro em Brasília.
      await get('/dashboard/seller?seller_id=414&mes=2026-12').expect(400);
      // 2025-12 ainda faz parte dos 12 meses (2025-12 a 2026-11).
      movimento = MOV_MES_PASSADO;
      await get('/dashboard/seller?seller_id=414&mes=2025-12').expect(200);
    });
  });

  describe('isolamento por vendedor e controle de acesso', () => {
    it('recusa requisição sem token de sessão (401)', async () => {
      await get('/dashboard/seller?seller_id=414&mes=2026-11', null).expect(401);
      expect(erp.movimentoVendedor).not.toHaveBeenCalled();
    });

    it('recusa perfil empresa mesmo com permissão dashboard.ver (403)', async () => {
      const res = await get(
        '/dashboard/seller?seller_id=414&mes=2026-11',
        TOKEN_EMPRESA,
      ).expect(403);

      expect(res.body.error).toContain('dados de vendedor');
      expect(erp.movimentoVendedor).not.toHaveBeenCalled();
    });

    it('recusa vendedor sem permissão dashboard.ver (403)', async () => {
      await get(
        '/dashboard/seller?seller_id=414&mes=2026-11',
        TOKEN_VENDEDOR_SEM_PERMISSAO,
      ).expect(403);
      expect(erp.movimentoVendedor).not.toHaveBeenCalled();
    });

    it('recusa conta sem codvend na sessão (403)', async () => {
      await get(
        '/dashboard/seller?seller_id=414&mes=2026-11',
        TOKEN_VENDEDOR_SEM_CODVEND,
      ).expect(403);
      expect(erp.movimentoVendedor).not.toHaveBeenCalled();
    });

    it('recusa seller_id de outro vendedor (com e sem mes) (403)', async () => {
      const resMes = await get('/dashboard/seller?seller_id=777&mes=2026-11').expect(403);
      expect(resMes.body.error).toContain('outro vendedor');
      expect(erp.movimentoVendedor).not.toHaveBeenCalled();
      expect(prisma.visits.count).not.toHaveBeenCalled();

      const resAtual = await get('/dashboard/seller?seller_id=777').expect(403);
      expect(resAtual.body.error).toContain('outro vendedor');
      expect(erp.movimentoVendedor).not.toHaveBeenCalled();
      expect(prisma.visits.count).not.toHaveBeenCalled();
    });

    it('aceita seller_id do próprio vendedor (414) com HTTP 200 (com e sem mes)', async () => {
      movimento = MOV_MES_PASSADO;

      await get('/dashboard/seller?seller_id=414&mes=2026-11').expect(200);

      expect(erp.movimentoVendedor).toHaveBeenCalledWith(414, expect.anything(), undefined);
      expect(prisma.visits.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ seller_code: 414 }),
        }),
      );

      erp.movimentoVendedor.mockClear();
      prisma.visits.count.mockClear();
      movimento = MOV_MES_CORRENTE;

      await get('/dashboard/seller?seller_id=414').expect(200);

      expect(erp.movimentoVendedor).toHaveBeenCalledWith(414, expect.anything(), '2026-12-02');
      expect(prisma.visits.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ seller_code: 414 }),
        }),
      );
    });
  });
});
