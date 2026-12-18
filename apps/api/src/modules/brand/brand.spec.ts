import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { BrandController } from './brand.controller';
import { BrandService } from './brand.service';
import { BuscaProdutosService } from '../catalogo-erp/busca-produtos.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';

/**
 * Contrato público de GET /brands (B2B-17): continua acessível sem sessão para
 * o filtro de marcas de `/busca` e devolve somente `{ nome, produtos }`.
 */
const API_KEY = 'chave-de-teste';

describe('GET /brands (B2B-17)', () => {
  let app: INestApplication;

  const repo = {
    marcas: jest.fn(async () => [
      { nome: '  SKF  ', produtos: 4953, campo_extra_interno: 'nao-vazar' },
      { nome: 'RAINHA DA SETE', produtos: 5060 },
      { nome: '   ', produtos: 10 },
    ]),
  };

  const prisma = { users: { findUnique: jest.fn() } };
  const tokens = { renovar: jest.fn(async () => null) };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;

    const modulo = await Test.createTestingModule({
      controllers: [BrandController],
      providers: [
        BrandService,
        { provide: BuscaProdutosService, useValue: repo },
        { provide: PrismaService, useValue: prisma },
        { provide: TokenService, useValue: tokens },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  it('sem X-API-KEY responde 401', async () => {
    await http().get('/brands').expect(401);
  });

  it('com X-API-KEY e sem sessão responde 200 apenas com nome e produtos', async () => {
    const res = await http()
      .get('/brands')
      .set('X-API-KEY', API_KEY)
      .expect(200);

    expect(res.body).toEqual({
      marcas: [
        { nome: 'SKF', produtos: 4953 },
        { nome: 'RAINHA DA SETE', produtos: 5060 },
      ],
    });
    for (const marca of res.body.marcas) {
      expect(Object.keys(marca).sort()).toEqual(['nome', 'produtos']);
    }
  });

  it('filtra por search e limit mantendo o mesmo contrato', async () => {
    const res = await http()
      .get('/brands?search=rainha&limit=1')
      .set('X-API-KEY', API_KEY)
      .expect(200);

    expect(res.body).toEqual({
      marcas: [{ nome: 'RAINHA DA SETE', produtos: 5060 }],
    });
  });
});
