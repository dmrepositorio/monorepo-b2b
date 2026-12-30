import 'reflect-metadata';

// sanitize-html puxa htmlparser2 (ESM), que o ts-jest não transpila; a
// higienização não é o que este teste prova, então devolvemos o HTML como veio.
jest.mock('sanitize-html', () => ({ __esModule: true, default: (html: string) => html }));

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PaginasController } from './paginas.controller';
import { PaginasService } from './paginas.service';
import { PrismaService } from '../../prisma/prisma.service';
import { TokenService } from '../../common/auth/token.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { PERMISSOES } from '../admin/permissions.catalog';

/**
 * Páginas no rodapé da loja (#60). Confere que o painel grava e lista
 * `no_rodape`/`ordem` (com a permissão exigida) e que o endpoint público do
 * rodapé só devolve páginas publicadas e marcadas, na ordem — deixando
 * rascunho e página não marcada de fora.
 */
const API_KEY = 'chave-de-teste';
const TOKEN_ADMIN = 'token-paginas-gerenciar';
const TOKEN_SEM_PERMISSAO = 'token-sem-permissao';

type Linha = {
  id: bigint;
  slug: string;
  titulo: string;
  conteudo: string;
  publicada: boolean;
  no_rodape: boolean;
  ordem: number;
  created_at: Date;
  updated_at: Date;
};

describe('Páginas no rodapé (#60)', () => {
  let app: INestApplication;
  const quando = new Date('2026-12-01T10:00:00.000Z');

  const base = (over: Partial<Linha>): Linha => ({
    id: 0n,
    slug: 'x',
    titulo: 'X',
    conteudo: '',
    publicada: true,
    no_rodape: false,
    ordem: 0,
    created_at: quando,
    updated_at: quando,
    ...over,
  });

  let linhas: Linha[];

  const prisma = {
    paginas: {
      findMany: jest.fn(async ({ where, select, orderBy }: any = {}) => {
        let rows = linhas.slice();
        if (where?.publicada !== undefined)
          rows = rows.filter((r) => r.publicada === where.publicada);
        if (where?.no_rodape !== undefined)
          rows = rows.filter((r) => r.no_rodape === where.no_rodape);
        // Ordena EXATAMENTE pelo orderBy que o serviço pedir (lista de
        // { campo: 'asc' | 'desc' }). Se o serviço não pedir ordenação, as
        // linhas saem na ordem de inserção — e a prova de ordem falha. Sort
        // estável + chaves ao contrário dá a ordenação multi-campo.
        const ordens = Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [];
        for (const o of [...ordens].reverse()) {
          const [campo, dir] = Object.entries(o)[0] as [keyof Linha, 'asc' | 'desc'];
          rows.sort((a, b) => {
            const av = a[campo] as string | number;
            const bv = b[campo] as string | number;
            const c =
              typeof av === 'string'
                ? av.localeCompare(bv as string)
                : av < (bv as number)
                  ? -1
                  : av > (bv as number)
                    ? 1
                    : 0;
            return dir === 'desc' ? -c : c;
          });
        }
        if (select) return rows.map((r) => ({ slug: r.slug, titulo: r.titulo }));
        return rows;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.slug !== undefined) return linhas.find((r) => r.slug === where.slug) ?? null;
        return linhas.find((r) => r.id === BigInt(where.id)) ?? null;
      }),
      findFirst: jest.fn(
        async ({ where }: any) =>
          linhas.find((r) => r.slug === where.slug && r.publicada === where.publicada) ?? null,
      ),
      create: jest.fn(async ({ data }: any) => {
        // Guarda de fato, para a listagem reler o registro recém-criado.
        const nova = base({ id: BigInt(100 + linhas.length), ...data });
        linhas.push(nova);
        return nova;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const atual = linhas.find((r) => r.id === BigInt(where.id))!;
        return { ...atual, ...data };
      }),
      delete: jest.fn(async () => ({})),
    },
    users: {
      findUnique: jest.fn(async ({ where }: any) => {
        const permissoes = where.id === 1n ? [PERMISSOES.ADMIN_PAGINAS_GERENCIAR] : [];
        return {
          id: where.id,
          name: 'Operador',
          email: 'op@exemplo.com',
          role: 'user',
          released: true,
          permissions: permissoes.map((permission) => ({ permission })),
          user_integrations: [],
        };
      }),
    },
  };

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      if (token === TOKEN_ADMIN) return { sid: 'sid-admin', userId: 1n, codvend: null };
      if (token === TOKEN_SEM_PERMISSAO) return { sid: 'sid-sem', userId: 2n, codvend: null };
      return null;
    }),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    const modulo = await Test.createTestingModule({
      controllers: [PaginasController],
      providers: [
        PaginasService,
        { provide: PrismaService, useValue: prisma },
        { provide: TokenService, useValue: tokens },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();
    app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    // Inserção fora de ordem e com empate de `ordem` (privacidade e ajuda, as
    // duas em 1) para a prova exigir ordem asc E o desempate por título.
    linhas = [
      base({
        id: 1n,
        slug: 'privacidade',
        titulo: 'Privacidade',
        publicada: true,
        no_rodape: true,
        ordem: 1,
      }),
      base({
        id: 4n,
        slug: 'oculta',
        titulo: 'Oculta',
        publicada: true,
        no_rodape: false,
        ordem: 0,
      }),
      base({
        id: 5n,
        slug: 'ajuda',
        titulo: 'Ajuda',
        publicada: true,
        no_rodape: true,
        ordem: 1,
      }),
      base({
        id: 2n,
        slug: 'quem-somos',
        titulo: 'Quem somos',
        publicada: true,
        no_rodape: true,
        ordem: 0,
      }),
      base({
        id: 3n,
        slug: 'rascunho',
        titulo: 'Rascunho',
        publicada: false,
        no_rodape: true,
        ordem: 0,
      }),
    ];
    jest.clearAllMocks();
  });

  const http = () => request(app.getHttpServer());

  it('o painel grava e lista rodapé e ordem', async () => {
    const criar = await http()
      .post('/paginas')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_ADMIN}`)
      .send({ slug: 'trocas', titulo: 'Trocas', conteudo: '<p>oi</p>', no_rodape: true, ordem: 5 })
      .expect(201);
    expect(criar.body.no_rodape).toBe(true);
    expect(criar.body.ordem).toBe(5);
    expect(prisma.paginas.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ no_rodape: true, ordem: 5 }) }),
    );

    const lista = await http()
      .get('/paginas')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_ADMIN}`)
      .expect(200);
    // Relê o registro recém-criado, com os campos gravados e sem o conteúdo.
    const criada = lista.body.find((p: any) => p.slug === 'trocas');
    expect(criada).toMatchObject({ no_rodape: true, ordem: 5 });
    expect(criada.conteudo).toBeUndefined();
  });

  it('sem permissão, bloqueia a gravação (403)', async () => {
    await http()
      .post('/paginas')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_SEM_PERMISSAO}`)
      .send({ slug: 'trocas', titulo: 'Trocas', conteudo: '<p>oi</p>' })
      .expect(403);
    expect(prisma.paginas.create).not.toHaveBeenCalled();
  });

  it('o rodapé pública traz só publicada e marcada, na ordem', async () => {
    const res = await http().get('/paginas/rodape').set('X-API-KEY', API_KEY).expect(200);
    // Ordem asc e, no empate (ordem 1), título asc: quem-somos (0), depois
    // Ajuda antes de Privacidade. Rascunho (não publicada) e Oculta (não
    // marcada) ficam de fora. Se o serviço largasse o orderBy, o mock
    // devolveria a ordem de inserção e esta asserção falharia.
    expect(res.body.map((p: any) => p.slug)).toEqual(['quem-somos', 'ajuda', 'privacidade']);
    expect(res.body.every((p: any) => p.conteudo === undefined)).toBe(true);
  });
});
