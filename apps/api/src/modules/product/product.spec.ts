import 'reflect-metadata';
import {
  BadRequestException,
  ForbiddenException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ProductController } from './product.controller';
import { ProductService } from './product.service';
import { PublicCatalogController } from '../public-catalog/public-catalog.controller';
import { PublicCatalogService } from '../public-catalog/public-catalog.service';
import { AcessoService } from '../../common/auth/acesso.service';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { ResponseWrapInterceptor } from '../../common/interceptors/response-wrap.interceptor';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaService } from '../sankhya/sankhya.service';
import { PERMISSOES } from '../admin/permissions.catalog';
import type { Sessao } from '../../common/auth/session.decorator';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { fakeClientesErp } from '../order/testing/fake-pedido-erp';

/**
 * Validação de `codemp` contra a empresa da sessão nas rotas de produto (B2B-21).
 *
 * Sobe os controllers com os guards, pipe de validação (mesma configuração do
 * `main.ts`), filtro de exceção e interceptor globais de verdade; só o ERP, o
 * Prisma e o ProductService são dublês para provar se a consulta chegou ou não
 * a ser executada e com qual `codemp`.
 */

const API_KEY = 'chave-de-teste-b2b-21';

type MockUser = {
  token: string;
  sid: string;
  userId: number;
  role: 'empresa' | 'vendedor' | 'admin' | 'gestor';
  codvend: number | null;
  codempDados: number | null;
  codempMeta?: number | null;
  codparc?: number | null;
};

const USUARIOS: Record<string, MockUser> = {
  empresaEmp1: {
    token: 'tok-empresa-1',
    sid: 'sid-empresa-1',
    userId: 10,
    role: 'empresa',
    codvend: 201,
    codempDados: 1,
    codparc: 5001,
  },
  vendedorEmp4: {
    token: 'tok-vendedor-4',
    sid: 'sid-vendedor-4',
    userId: 20,
    role: 'vendedor',
    codvend: 414,
    codempDados: 4,
  },
  vendedorSemDadosComMeta: {
    token: 'tok-vendedor-meta-3',
    sid: 'sid-vendedor-meta-3',
    userId: 21,
    role: 'vendedor',
    codvend: 415,
    codempDados: null,
    codempMeta: 3,
  },
  vendedorSemEmpresa: {
    token: 'tok-vendedor-fallback',
    sid: 'sid-vendedor-fallback',
    userId: 22,
    role: 'vendedor',
    codvend: 416,
    codempDados: null,
    codempMeta: null,
  },
  admin: {
    token: 'tok-admin',
    sid: 'sid-admin',
    userId: 1,
    role: 'admin',
    codvend: null,
    codempDados: null,
  },
};

function criarValidationPipe() {
  return new ValidationPipe({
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
  });
}

describe('B2B-21 — GET /products* valida codemp contra a sessão', () => {
  let app: INestApplication;
  const origEnvCodemp = process.env.EMPRESA_PADRAO_CODEMP;

  const productService = {
    search: jest.fn(),
    findOne: jest.fn(),
    findSimilares: jest.fn(),
    findCodigosSimilares: jest.fn(),
    promocoes: jest.fn(),
  };

  const sankhya = {
    queryFirst: jest.fn(),
  };

  const porToken = new Map(Object.values(USUARIOS).map((u) => [u.token, u]));
  const porId = new Map(Object.values(USUARIOS).map((u) => [u.userId, u]));

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      const u = porToken.get(token);
      if (!u) return null;
      return {
        sid: u.sid,
        userId: u.userId,
        codvend: u.codvend,
        codemp: u.codempDados,
      };
    }),
  };

  const prisma = {
    users: {
      findUnique: jest.fn(async ({ where }: { where: { id: number } }) => {
        const u = porId.get(where.id);
        if (!u) return null;
        return {
          id: BigInt(u.userId),
          name: u.role,
          email: `${u.role}@teste.local`,
          role: u.role,
          released: true,
          permissions: [{ permission: PERMISSOES.CATALOGO_VER }],
          user_integrations: [
            ...(u.role === 'vendedor'
              ? [
                  {
                    type: 'vendor',
                    seller_code: u.codvend,
                    erp_sync_id: String(u.userId),
                    meta: u.codempMeta ? { codemp: u.codempMeta } : null,
                  },
                ]
              : []),
            ...(u.role === 'empresa'
              ? [
                  {
                    type: 'company',
                    seller_code: u.codvend,
                    erp_sync_id: String(u.codparc),
                    meta: null,
                  },
                ]
              : []),
          ],
        };
      }),
    },
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    delete process.env.EMPRESA_PADRAO_CODEMP;

    const modulo = await Test.createTestingModule({
      controllers: [ProductController, PublicCatalogController],
      providers: [
        PublicCatalogService,
        AcessoService,
        { provide: ClientesErpService, useValue: fakeClientesErp({}) },
        { provide: ProductService, useValue: productService },
        { provide: SankhyaService, useValue: sankhya },
        { provide: TokenService, useValue: tokens },
        { provide: PrismaService, useValue: prisma },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(criarValidationPipe());
    app.useGlobalInterceptors(new ResponseWrapInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    productService.search.mockResolvedValue({
      codtab: 0,
      proximo: null,
      produtos: [
        {
          codprod: 1,
          preco: 495.99,
          preco_original: null,
          disponivel: 12,
          unidades: [
            {
              codvol: 'UN',
              descricao: 'UNIDADE',
              fator: 1,
              multiplicador: 1,
              passo: 1,
              padrao: true,
              disponivel: 12,
            },
          ],
        },
      ],
    });
    productService.findOne.mockResolvedValue({
      codprod: 1,
      codtab: 0,
      preco: 495.99,
      preco_original: null,
      disponivel: 12,
      unidades: [
        {
          codvol: 'UN',
          descricao: 'UNIDADE',
          fator: 1,
          multiplicador: 1,
          passo: 1,
          padrao: true,
          disponivel: 12,
        },
      ],
      estoque_por_local: [
        {
          codemp: 1,
          empresa: 'FILIAL TESTE',
          codlocal: 101,
          local: 'DEPOSITO PRINCIPAL',
          estoque: 15,
          reservado: 3,
          disponivel: 12,
          atualizado_em: null,
        },
      ],
    });
    productService.findSimilares.mockResolvedValue({
      produtos: [
        {
          codprod: 2,
          preco: 120.0,
          preco_original: null,
          disponivel: 8,
          unidades: [
            {
              codvol: 'UN',
              descricao: 'UNIDADE',
              fator: 1,
              multiplicador: 1,
              passo: 1,
              padrao: true,
              disponivel: 8,
            },
          ],
        },
      ],
    });
    productService.promocoes.mockResolvedValue({
      produtos: [],
    });
  });

  afterAll(async () => {
    if (origEnvCodemp === undefined) {
      delete process.env.EMPRESA_PADRAO_CODEMP;
    } else {
      process.env.EMPRESA_PADRAO_CODEMP = origEnvCodemp;
    }
    await app.close();
  });

  describe('GET /products', () => {
    it('aceita codemp igual ao da sessão (empresa)', async () => {
      const res = await request(app.getHttpServer())
        .get('/products?codemp=1')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.empresaEmp1.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.produtos).toHaveLength(1);
      expect(productService.search).toHaveBeenCalledTimes(1);
      expect(productService.search).toHaveBeenCalledWith(
        expect.objectContaining({ codemp: 1, codparc: 5001 }),
      );
    });

    it('rejeita com 403 sem devolver dados quando codemp não pertence à sessão (empresa)', async () => {
      const res = await request(app.getHttpServer())
        .get('/products?codemp=57')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.empresaEmp1.token}`);

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        status: 'exception',
        trace_id: expect.any(String),
        show: false,
        error: 'Empresa não autorizada para esta sessão.',
      });
      expect(res.body.data).toBeUndefined();
      expect(productService.search).not.toHaveBeenCalled();
    });

    it('rejeita com 403 quando vendedor envia codemp diferente da sessão', async () => {
      const res = await request(app.getHttpServer())
        .get('/products?codemp=1')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.vendedorEmp4.token}`);

      expect(res.status).toBe(403);
      expect(productService.search).not.toHaveBeenCalled();
    });

    it('aceita quando vendedor envia o próprio codemp da sessão', async () => {
      const res = await request(app.getHttpServer())
        .get('/products?codemp=4')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.vendedorEmp4.token}`);

      expect(res.status).toBe(200);
      expect(productService.search).toHaveBeenCalledWith(
        expect.objectContaining({ codemp: 4 }),
      );
    });

    it('sem codemp usa a empresa da sessão', async () => {
      const res = await request(app.getHttpServer())
        .get('/products')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.vendedorEmp4.token}`);

      expect(res.status).toBe(200);
      expect(productService.search).toHaveBeenCalledWith(
        expect.objectContaining({ codemp: 4 }),
      );
    });

    it('codemp=0 continua retornando erro de empresa inválida', async () => {
      const res = await request(app.getHttpServer())
        .get('/products?codemp=0')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.empresaEmp1.token}`);

      expect(res.status).toBe(412);
      expect(res.body.error).toEqual({ codemp: ['Empresa inválida'] });
      expect(productService.search).not.toHaveBeenCalled();
    });

    it('codemp não numérico ou vazio retorna erro de empresa inválida', async () => {
      for (const qs of ['codemp=abc', 'codemp=-2', 'codemp=']) {
        const res = await request(app.getHttpServer())
          .get(`/products?${qs}`)
          .set('X-API-KEY', API_KEY)
          .set('Authorization', `Bearer ${USUARIOS.empresaEmp1.token}`);

        expect(res.status).toBe(412);
        expect(res.body.error).toEqual(
          expect.objectContaining({ codemp: expect.arrayContaining(['Empresa inválida']) }),
        );
      }
      expect(productService.search).not.toHaveBeenCalled();
    });

    it('cai no meta.codemp do user_integrations quando user_sessions.dados não traz empresa', async () => {
      const ok = await request(app.getHttpServer())
        .get('/products?codemp=3')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.vendedorSemDadosComMeta.token}`);
      expect(ok.status).toBe(200);
      expect(productService.search).toHaveBeenCalledWith(
        expect.objectContaining({ codemp: 3 }),
      );

      const negado = await request(app.getHttpServer())
        .get('/products?codemp=1')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.vendedorSemDadosComMeta.token}`);
      expect(negado.status).toBe(403);
    });

    it('cai em EMPRESA_PADRAO_CODEMP (1) quando nem dados nem meta definem codemp', async () => {
      const res = await request(app.getHttpServer())
        .get('/products')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.vendedorSemEmpresa.token}`);
      expect(res.status).toBe(200);
      expect(productService.search).toHaveBeenCalledWith(
        expect.objectContaining({ codemp: 1 }),
      );
    });

    it('admin (back office) pode consultar qualquer codemp válido ou omitir', async () => {
      const comCodemp = await request(app.getHttpServer())
        .get('/products?codemp=4')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.admin.token}`);
      expect(comCodemp.status).toBe(200);
      expect(productService.search).toHaveBeenCalledWith(
        expect.objectContaining({ codemp: 4 }),
      );

      const semCodemp = await request(app.getHttpServer())
        .get('/products')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.admin.token}`);
      expect(semCodemp.status).toBe(200);
      expect(productService.search).toHaveBeenLastCalledWith(
        expect.objectContaining({ codemp: 1 }),
      );
    });
  });

  describe('GET /products/:codprod', () => {
    it('aceita codemp igual ao da sessão', async () => {
      const res = await request(app.getHttpServer())
        .get('/products/1?codemp=1')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.empresaEmp1.token}`);

      expect(res.status).toBe(200);
      expect(productService.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ codprod: 1, codemp: 1, codparc: 5001 }),
      );
    });

    it('rejeita com 403 sem devolver dados quando codemp não pertence à sessão', async () => {
      const res = await request(app.getHttpServer())
        .get('/products/1?codemp=57')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.empresaEmp1.token}`);

      expect(res.status).toBe(403);
      expect(res.body.data).toBeUndefined();
      expect(res.body.error).toBe('Empresa não autorizada para esta sessão.');
      expect(productService.findOne).not.toHaveBeenCalled();
    });

    it('sem codemp usa a empresa da sessão', async () => {
      const res = await request(app.getHttpServer())
        .get('/products/1')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.vendedorEmp4.token}`);

      expect(res.status).toBe(200);
      expect(productService.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ codprod: 1, codemp: 4 }),
      );
    });

    it('codemp=0 continua retornando erro de empresa inválida', async () => {
      const res = await request(app.getHttpServer())
        .get('/products/1?codemp=0')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.empresaEmp1.token}`);

      expect(res.status).toBe(412);
      expect(res.body.error).toEqual({ codemp: ['Empresa inválida'] });
      expect(productService.findOne).not.toHaveBeenCalled();
    });
  });

  describe('Rotas irmãs em ProductController (/promocoes e /:codprod/similares)', () => {
    it('GET /products/promocoes valida codemp contra a sessão e aceita ausente', async () => {
      const negado = await request(app.getHttpServer())
        .get('/products/promocoes?codprods=1,2&codemp=99')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.empresaEmp1.token}`);
      expect(negado.status).toBe(403);
      expect(productService.promocoes).not.toHaveBeenCalled();

      const ausente = await request(app.getHttpServer())
        .get('/products/promocoes?codprods=1,2')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.vendedorEmp4.token}`);
      expect(ausente.status).toBe(200);
      expect(productService.promocoes).toHaveBeenCalledWith(
        expect.objectContaining({ codprods: [1, 2], codemp: 4 }),
      );
    });

    it('GET /products/:codprod/similares valida codemp contra a sessão e aceita ausente', async () => {
      const negado = await request(app.getHttpServer())
        .get('/products/1/similares?codemp=99')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.empresaEmp1.token}`);
      expect(negado.status).toBe(403);
      expect(productService.findSimilares).not.toHaveBeenCalled();

      const ausente = await request(app.getHttpServer())
        .get('/products/1/similares')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${USUARIOS.vendedorEmp4.token}`);
      expect(ausente.status).toBe(200);
      expect(productService.findSimilares).toHaveBeenCalledWith(
        expect.objectContaining({ codprod: 1, codemp: 4 }),
      );
    });
  });

  describe('Regressão: catálogo público (/public/products) não muda', () => {
    it('continua aceitando codemp como filial livre, sem preço e sem saldo', async () => {
      const res = await request(app.getHttpServer())
        .get('/public/products?codemp=4')
        .set('X-API-KEY', API_KEY);

      expect(res.status).toBe(200);
      expect(productService.search).toHaveBeenCalledWith(
        expect.objectContaining({ codemp: 4, semPreco: true }),
      );
      expect(res.body.data.produtos[0].preco).toBeUndefined();
      expect(res.body.data.produtos[0]).not.toHaveProperty('preco');
      expect(res.body.data.produtos[0]).not.toHaveProperty('disponivel');
      expect(res.body.data.produtos[0]).not.toHaveProperty('estoque_por_local');
      expect(res.body.data.produtos[0].unidades[0]).not.toHaveProperty('disponivel');
      expect(res.body.data.produtos[0].unidades[0]).toMatchObject({
        codvol: 'UN',
        descricao: 'UNIDADE',
        fator: 1,
        multiplicador: 1,
        passo: 1,
        padrao: true,
      });
    });
  });
});

describe('TokenService.renovar — extração de codemp da sessão', () => {
  it('lê dados.empresa.codemp de user_sessions quando positivo e devolve null caso contrário', async () => {
    const update = jest.fn();
    const tokenService = new TokenService({
      user_sessions: { update },
    } as unknown as PrismaService);

    update.mockResolvedValueOnce({
      id: 'sid-1',
      user_id: BigInt(10),
      codvend: 414,
      dados: { empresa: { codemp: 4 } },
    });
    expect(await tokenService.renovar('tok-valido')).toEqual({
      sid: 'sid-1',
      userId: 10,
      codvend: 414,
      codemp: 4,
    });

    update.mockResolvedValueOnce({
      id: 'sid-2',
      user_id: BigInt(10),
      codvend: 414,
      dados: { empresa: { codemp: 0 } },
    });
    expect(await tokenService.renovar('tok-zero')).toEqual({
      sid: 'sid-2',
      userId: 10,
      codvend: 414,
      codemp: null,
    });

    update.mockResolvedValueOnce({
      id: 'sid-3',
      user_id: BigInt(1),
      codvend: null,
      dados: null,
    });
    expect(await tokenService.renovar('tok-sem-dados')).toEqual({
      sid: 'sid-3',
      userId: 1,
      codvend: null,
      codemp: null,
    });
  });
});

describe('AcessoService.empresa — regras diretas', () => {
  const acesso = new AcessoService({} as unknown as ClientesErpService);

  const baseSessao: Sessao = {
    id: 1,
    sid: 'sid',
    nome: 'Teste',
    email: 'teste@local',
    perfil: 'empresa',
    codvendSessao: 10,
    codvend: null,
    codparc: 500,
    codemp: 4,
    origemPedido: 'empresa',
    podeAjustarPreco: false,
    permissoes: [],
  };

  it('retorna a empresa da sessão quando codemp omitido ou igual', () => {
    expect(acesso.empresa(baseSessao, undefined)).toBe(4);
    expect(acesso.empresa(baseSessao, null)).toBe(4);
    expect(acesso.empresa(baseSessao, 4)).toBe(4);
  });

  it('lança ForbiddenException quando codemp diverge', () => {
    expect(() => acesso.empresa(baseSessao, 1)).toThrow(ForbiddenException);
  });

  it('permite qualquer codemp para gestor/admin', () => {
    expect(acesso.empresa({ ...baseSessao, perfil: 'gestor' }, 50)).toBe(50);
    expect(acesso.empresa({ ...baseSessao, perfil: 'admin' }, 50)).toBe(50);
  });
});
