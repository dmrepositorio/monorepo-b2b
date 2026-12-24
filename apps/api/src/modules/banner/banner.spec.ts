import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Readable } from 'node:stream';
import request from 'supertest';
import { BannerController } from './banner.controller';
import { BannerService } from './banner.service';
import { StorageService } from '../checkin/storage.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { PERMISSOES } from '../admin/permissions.catalog';

/**
 * O módulo de banners de ponta a ponta, com os guards globais de verdade
 * (API key + sessão) e o Prisma trocado por uma tabela em memória.
 *
 * A tabela falsa avalia o `where` que o service monta (igualdade, `null`,
 * `lte`, `gt`, `AND`, `OR`), então o filtro de agenda é exercitado pelo que a
 * consulta pede, não por uma cópia da regra.
 */

const API_KEY = 'chave-de-teste';
const TOKEN_GERENTE = 'token-com-permissao';
const TOKEN_SEM_PERMISSAO = 'token-sem-permissao';

type Linha = {
  id: bigint;
  slot: string;
  object_key: string;
  mime: string;
  bytes: number;
  titulo: string | null;
  link: string | null;
  ordem: number;
  ativo: boolean;
  inicia_em: Date | null;
  termina_em: Date | null;
  created_at: Date;
  updated_at?: Date;
};

function casa(linha: any, where: any): boolean {
  if (!where) return true;
  return Object.entries(where).every(([campo, cond]: [string, any]) => {
    if (campo === 'AND') return (cond as any[]).every((w) => casa(linha, w));
    if (campo === 'OR') return (cond as any[]).some((w) => casa(linha, w));
    const valor = linha[campo];
    if (cond === null) return valor === null;
    if (cond instanceof Date) return valor?.getTime() === cond.getTime();
    if (typeof cond === 'object') {
      if (valor === null || valor === undefined) return false;
      if ('lte' in cond && !(valor <= cond.lte)) return false;
      if ('gt' in cond && !(valor > cond.gt)) return false;
      return true;
    }
    return valor === cond;
  });
}

function ordenar(linhas: Linha[], orderBy: any) {
  const regras: [string, 'asc' | 'desc'][] = (
    Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : []
  ).map((o: any) => Object.entries(o)[0] as [string, 'asc' | 'desc']);
  return [...linhas].sort((a: any, b: any) => {
    for (const [campo, dir] of regras) {
      if (a[campo] < b[campo]) return dir === 'asc' ? -1 : 1;
      if (a[campo] > b[campo]) return dir === 'asc' ? 1 : -1;
    }
    return 0;
  });
}

function tabelaDeBanners() {
  let linhas: Linha[] = [];
  let proximo = 1n;
  return {
    reset(novas: Partial<Linha>[]) {
      proximo = 1n;
      linhas = novas.map((n) => ({
        id: proximo++,
        slot: 'home_principal',
        object_key: 'banners/x.png',
        mime: 'image/png',
        bytes: 10,
        titulo: null,
        link: null,
        ordem: 0,
        ativo: true,
        inicia_em: null,
        termina_em: null,
        created_at: new Date('2026-01-01T00:00:00Z'),
        ...n,
      }));
    },
    findMany: jest.fn(async ({ where, orderBy }: any = {}) =>
      ordenar(linhas.filter((l) => casa(l, where)), orderBy),
    ),
    findFirst: jest.fn(
      async ({ where, orderBy }: any = {}) =>
        ordenar(linhas.filter((l) => casa(l, where)), orderBy)[0] ?? null,
    ),
    findUnique: jest.fn(
      async ({ where }: any) => linhas.find((l) => l.id === where.id) ?? null,
    ),
    create: jest.fn(async ({ data }: any) => {
      const linha = { id: proximo++, ativo: true, created_at: new Date(), ...data };
      linhas.push(linha);
      return linha;
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const linha = linhas.find((l) => l.id === where.id)!;
      Object.assign(linha, data);
      return linha;
    }),
    delete: jest.fn(async ({ where }: any) => {
      linhas = linhas.filter((l) => l.id !== where.id);
    }),
  };
}

describe('Banners', () => {
  let app: INestApplication;
  const banners = tabelaDeBanners();
  const storage = {
    enviar: jest.fn(async (chave: string) => chave),
    remover: jest.fn(async () => undefined),
    ler: jest.fn(),
  };

  const usuarios: Record<string, { id: bigint; permissoes: string[] }> = {
    [TOKEN_GERENTE]: { id: 1n, permissoes: [PERMISSOES.ADMIN_BANNERS_GERENCIAR] },
    [TOKEN_SEM_PERMISSAO]: { id: 2n, permissoes: [] },
  };

  let segundosGravados: string | null = null;
  const prisma = {
    banners,
    settings: {
      findUnique: jest.fn(async () =>
        segundosGravados === null ? null : { valor: segundosGravados },
      ),
      upsert: jest.fn(async ({ update }: any) => {
        segundosGravados = update.valor;
      }),
    },
    users: {
      findUnique: jest.fn(async ({ where }: any) => {
        const u = Object.values(usuarios).find((x) => x.id === where.id);
        if (!u) return null;
        return {
          id: u.id,
          name: 'Teste',
          email: 'teste@exemplo.com',
          role: 'user',
          released: true,
          permissions: u.permissoes.map((permission) => ({ permission })),
          user_integrations: [],
        };
      }),
    },
  };

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      const u = usuarios[token];
      return u ? { sid: `sid-${token}`, userId: u.id, codvend: null } : null;
    }),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;
    process.env.API_PUBLIC_URL = 'https://api.teste/api';

    const modulo = await Test.createTestingModule({
      controllers: [BannerController],
      providers: [
        BannerService,
        { provide: StorageService, useValue: storage },
        { provide: PrismaService, useValue: prisma },
        { provide: TokenService, useValue: tokens },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    app = modulo.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const umDia = 24 * 60 * 60 * 1000;
  const ontem = () => new Date(Date.now() - umDia);
  const amanha = () => new Date(Date.now() + umDia);

  describe('GET /banners sem slot (só API key)', () => {
    beforeEach(() => {
      banners.reset([
        // 1: antes da entrada — entra amanhã.
        { slot: 'home_principal', titulo: 'antes', inicia_em: amanha() },
        // 2: dentro da janela.
        { slot: 'home_principal', titulo: 'dentro', inicia_em: ontem(), termina_em: amanha() },
        // 3: depois da saída — saiu ontem.
        { slot: 'home_revisao', titulo: 'depois', termina_em: ontem() },
        // 4: desligado, ainda que sem agenda.
        { slot: 'popup', titulo: 'desligado', ativo: false },
        // 5: ligado sem agenda, em outro espaço.
        { slot: 'popup_app', titulo: 'sem agenda' },
      ]);
    });

    it('sem API key responde 401', async () => {
      await http().get('/banners').expect(401);
    });

    it('não devolve peça antes da entrada', async () => {
      const res = await http().get('/banners').set('X-API-KEY', API_KEY).expect(200);
      expect(res.body.banners.map((b: any) => b.titulo)).not.toContain('antes');
    });

    it('devolve a peça dentro da janela', async () => {
      const res = await http().get('/banners').set('X-API-KEY', API_KEY).expect(200);
      expect(res.body.banners.map((b: any) => b.titulo)).toContain('dentro');
    });

    it('não devolve peça depois da saída', async () => {
      const res = await http().get('/banners').set('X-API-KEY', API_KEY).expect(200);
      expect(res.body.banners.map((b: any) => b.titulo)).not.toContain('depois');
    });

    it('não devolve peça desligada', async () => {
      const res = await http().get('/banners').set('X-API-KEY', API_KEY).expect(200);
      expect(res.body.banners.map((b: any) => b.titulo)).not.toContain('desligado');
    });

    it('devolve as peças no ar de todos os espaços', async () => {
      const res = await http().get('/banners').set('X-API-KEY', API_KEY).expect(200);
      expect(res.body.banners.map((b: any) => [b.slot, b.titulo])).toEqual([
        ['home_principal', 'dentro'],
        ['popup_app', 'sem agenda'],
      ]);
      expect(res.body.banners.every((b: any) => b.ativo)).toBe(true);
    });

    it('com slot mantém o mesmo filtro', async () => {
      const res = await http()
        .get('/banners?slot=home_principal')
        .set('X-API-KEY', API_KEY)
        .expect(200);
      expect(res.body.slot).toBe('home_principal');
      expect(res.body.banners.map((b: any) => b.titulo)).toEqual(['dentro']);
    });

    it('entrada exatamente agora já está no ar; saída exatamente agora já saiu', async () => {
      const agora = new Date('2026-06-01T12:00:00Z');
      jest.useFakeTimers({ now: agora, doNotFake: ['nextTick', 'setImmediate'] });
      try {
        banners.reset([
          { titulo: 'entra agora', inicia_em: agora },
          { titulo: 'sai agora', termina_em: agora },
        ]);
        const res = await http().get('/banners').set('X-API-KEY', API_KEY).expect(200);
        expect(res.body.banners.map((b: any) => b.titulo)).toEqual(['entra agora']);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('GET /banners/admin', () => {
    beforeEach(() => {
      banners.reset([
        { titulo: 'no ar' },
        { titulo: 'desligado', ativo: false },
        { titulo: 'agendado', inicia_em: amanha() },
        { titulo: 'vencido', termina_em: ontem() },
      ]);
    });

    it('sem login responde 401', async () => {
      await http().get('/banners/admin').set('X-API-KEY', API_KEY).expect(401);
    });

    it('sem admin.banners.gerenciar responde 403', async () => {
      await http()
        .get('/banners/admin')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${TOKEN_SEM_PERMISSAO}`)
        .expect(403);
    });

    it('com a permissão responde 200 com tudo, inclusive desligado e fora da agenda', async () => {
      const res = await http()
        .get('/banners/admin')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${TOKEN_GERENTE}`)
        .expect(200);
      expect(res.body.banners.map((b: any) => b.titulo).sort()).toEqual(
        ['agendado', 'desligado', 'no ar', 'vencido'].sort(),
      );
    });
  });

  describe('link do banner', () => {
    beforeEach(() => banners.reset([{ titulo: 'existente' }]));

    const criar = (campos: Record<string, string>) => {
      const req = http()
        .post('/banners')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${TOKEN_GERENTE}`)
        .field('slot', 'home_principal')
        .attach('imagem', Buffer.from('png'), { filename: 'a.png', contentType: 'image/png' });
      for (const [k, v] of Object.entries(campos)) req.field(k, v);
      return req;
    };

    const editar = (corpo: Record<string, unknown>) =>
      http()
        .patch('/banners/1')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${TOKEN_GERENTE}`)
        .send(corpo);

    it.each([
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'http://exemplo.com',
      '//exemplo.com',
      '/\\exemplo.com',
      'https:///exemplo.com',
      'data:text/html,oi',
      'busca?grupo=1',
    ])('recusa %p com 400 ao criar e ao editar', async (link) => {
      await criar({ link }).expect(400);
      await editar({ link }).expect(400);
      expect(storage.enviar).not.toHaveBeenCalled();
    });

    it.each(['/busca?grupo=12', '/', 'https://socialdistribuidora.com.br/promo', ''])(
      'aceita %p',
      async (link) => {
        await criar({ link }).expect(200);
        await editar({ link }).expect(200);
      },
    );

    afterEach(() => storage.enviar.mockClear());
  });

  describe('agenda ao salvar', () => {
    const base = new Date('2026-12-01T10:00:00.000Z');
    const antes = new Date(base.getTime() - 60_000).toISOString();

    beforeEach(() => banners.reset([{ titulo: 'existente', inicia_em: base }]));

    const criar = (inicia: string, termina: string) =>
      http()
        .post('/banners')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${TOKEN_GERENTE}`)
        .field('slot', 'home_principal')
        .field('inicia_em', inicia)
        .field('termina_em', termina)
        .attach('imagem', Buffer.from('png'), { filename: 'a.png', contentType: 'image/png' });

    const editar = (corpo: Record<string, unknown>) =>
      http()
        .patch('/banners/1')
        .set('X-API-KEY', API_KEY)
        .set('Authorization', `Bearer ${TOKEN_GERENTE}`)
        .send(corpo);

    it('criar com saída antes da entrada dá 400', async () => {
      await criar(base.toISOString(), antes).expect(400);
    });

    it('criar com saída igual à entrada dá 400', async () => {
      await criar(base.toISOString(), base.toISOString()).expect(400);
    });

    it('criar com saída depois da entrada passa', async () => {
      await criar(antes, base.toISOString()).expect(200);
    });

    it('editar as duas datas com saída antes ou igual à entrada dá 400', async () => {
      await editar({ inicia_em: base.toISOString(), termina_em: antes }).expect(400);
      await editar({ inicia_em: base.toISOString(), termina_em: base.toISOString() }).expect(400);
    });

    it('editar só a saída para antes da entrada já gravada dá 400', async () => {
      await editar({ termina_em: antes }).expect(400);
      await editar({ termina_em: base.toISOString() }).expect(400);
    });

    it('editar só a entrada para depois da saída já gravada dá 400', async () => {
      banners.reset([{ titulo: 'existente', termina_em: base }]);
      await editar({ inicia_em: new Date(base.getTime() + 60_000).toISOString() }).expect(400);
    });

    it('editar com saída depois da entrada passa', async () => {
      await editar({ termina_em: new Date(base.getTime() + 60_000).toISOString() }).expect(200);
    });
  });

  const logado = (req: request.Test) =>
    req.set('X-API-KEY', API_KEY).set('Authorization', `Bearer ${TOKEN_GERENTE}`);

  describe('tempo da rotação', () => {
    beforeEach(() => {
      segundosGravados = null;
      banners.reset([{ titulo: 'a' }]);
    });
    const naLoja = async () =>
      (await http().get('/banners?slot=home_principal').set('X-API-KEY', API_KEY)).body.segundos;

    it('sem nada gravado usa o padrão; gravado, a loja recebe o tempo novo', async () => {
      expect(await naLoja()).toBe(6);
      await logado(http().put('/banners/rotacao')).send({ segundos: 10 }).expect(200);
      expect(await naLoja()).toBe(10);
    });

    it.each([2, 31, 5.5, 'x', null])('recusa %p', async (segundos) => {
      await logado(http().put('/banners/rotacao')).send({ segundos }).expect(400);
      expect(segundosGravados).toBeNull();
    });

    it('valor inválido no banco vale como o padrão', async () => {
      segundosGravados = '0';
      expect(await naLoja()).toBe(6);
    });

    it('só API key não muda o tempo', async () => {
      await http().put('/banners/rotacao').set('X-API-KEY', API_KEY).send({ segundos: 9 }).expect(401);
    });
  });

  describe('versão de celular', () => {
    beforeEach(() => {
      banners.reset([]);
      storage.enviar.mockReset().mockImplementation(async (chave: string) => chave);
      storage.remover.mockClear();
    });
    const criar = (slot = 'home_principal') =>
      logado(http().post('/banners'))
        .field('slot', slot)
        .attach('imagem', Buffer.from('a'), { filename: 'a.png', contentType: 'image/png' })
        .attach('imagem_celular', Buffer.from('b'), { filename: 'b.webp', contentType: 'image/webp' });

    it('grava as duas artes, entrega cada uma com o seu tipo e apaga as duas', async () => {
      const res = await criar().expect(200);
      expect(res.body.url_celular).toBe('https://api.teste/api/banners/1/imagem?versao=celular');
      const chaves = storage.enviar.mock.calls.map((c: any) => c[0]);
      expect(chaves[1]).toMatch(/-celular\.webp$/);

      storage.ler.mockImplementation(async () => Readable.from(['x']));
      const img = await http().get('/banners/1/imagem?versao=celular').expect(200);
      expect(img.headers['content-type']).toContain('image/webp');
      expect(storage.ler).toHaveBeenLastCalledWith(chaves[1]);

      await logado(http().delete('/banners/1')).expect(200);
      expect(storage.remover.mock.calls.map((c: any) => c[0])).toEqual(chaves);
    });

    it('banner sem recorte entrega a arte do computador', async () => {
      banners.reset([{ object_key: 'banners/x.png' }]);
      await http().get('/banners/1/imagem?versao=celular').expect(200);
      expect(storage.ler).toHaveBeenLastCalledWith('banners/x.png');
    });

    it('falha no envio da segunda arte não deixa a primeira órfã', async () => {
      storage.enviar
        .mockImplementationOnce(async (c: string) => c)
        .mockRejectedValueOnce(new Error('fora do ar'));
      await criar().expect(500);
      expect(storage.remover).toHaveBeenCalledTimes(2);
    });

    it('espaço que não usa versão de celular recusa', async () => {
      await criar('popup').expect(400);
      expect(storage.enviar).not.toHaveBeenCalled();
    });

    it('sem imagem nenhuma responde 400', async () => {
      await logado(http().post('/banners')).field('slot', 'popup').expect(400);
    });
  });
});
