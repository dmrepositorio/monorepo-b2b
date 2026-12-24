import 'reflect-metadata';
import { Controller, Get, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { SessionGuard } from '../auth/session.guard';
import { Autenticado, PERMISSOES_KEY, RequirePermission, Sessao, SomenteAdmin, UsuarioLogado } from '../auth/session.decorator';
import { TokenService } from '../auth/token.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PERMISSOES } from '../../modules/admin/permissions.catalog';
import { LicencaController } from '../../modules/admin/licenca.controller';
import { AdminUserController } from '../../modules/admin/admin.controller';
import { AdminUserService } from '../../modules/admin/admin-user.service';
import { MailController } from '../../modules/mail/mail.controller';
import { SettingsController } from '../../modules/settings/settings.controller';
import { LICENCA_CHAVE, LicencaService, lerDesligados } from './licenca.service';
import { ExigeRecurso } from './recurso.decorator';
import { CATALOGO_RECURSOS, RECURSOS, TODOS_RECURSOS } from './recursos.catalog';

@Controller('t')
class RotasController {
  @Get('publica')
  publica() {
    return { ok: true };
  }

  @Get('placa')
  @ExigeRecurso(RECURSOS.BUSCA_VEICULO)
  placa() {
    return { ok: true };
  }

  @Get('agenda')
  @RequirePermission(PERMISSOES.AGENDA_VER)
  agenda(@UsuarioLogado() u: Sessao) {
    return { permissoes: u.permissoes };
  }

  @Get('pedidos')
  @RequirePermission(PERMISSOES.PEDIDOS_VER)
  pedidos(@UsuarioLogado() u: Sessao) {
    return { permissoes: u.permissoes };
  }

  @Get('credencial')
  @SomenteAdmin()
  credencial() {
    return { ok: true };
  }

  @Get('eu')
  @Autenticado()
  eu(@UsuarioLogado() u: Sessao) {
    return { perfil: u.perfil, origemPedido: u.origemPedido };
  }
}

const usuario = (id: number, role: string, permissoes: string[]) => ({
  id: BigInt(id),
  name: role,
  email: `${role}@x.com`,
  documento: null,
  role,
  released: true,
  permissions: permissoes.map((permission) => ({ permission })),
  user_integrations: role === 'vendedor' ? [{ type: 'vendor', seller_code: 7, erp_sync_id: null }] : [],
});

describe('Licenciamento por recurso', () => {
  let app: INestApplication;
  let licenca: LicencaService;
  const settings = new Map<string, string | null>();

  const usuarios: Record<string, any> = {
    '1': usuario(1, 'admin', []),
    '2': usuario(2, 'vendedor', [PERMISSOES.AGENDA_VER, PERMISSOES.PEDIDOS_VER]),
    '3': usuario(3, 'empresa', [PERMISSOES.PEDIDOS_VER]),
    '4': {
      ...usuario(4, 'supervisor', [PERMISSOES.PEDIDOS_VER, PERMISSOES.ADMIN_USUARIOS_GERENCIAR]),
      user_integrations: [{ type: 'vendor', seller_code: 9, erp_sync_id: null }],
    },
  };
  const tokens: Record<string, any> = {
    admin: { sid: 's1', userId: BigInt(1), codvend: null },
    vendedor: { sid: 's2', userId: BigInt(2), codvend: 7 },
    empresa: { sid: 's3', userId: BigInt(3), codvend: null },
    supervisor: { sid: 's4', userId: BigInt(4), codvend: 9 },
  };

  const contas = {
    porId: jest.fn(async (id: number) => ({ id, perfil: id === 1 ? 'admin' : 'vendedor' })),
    atualizar: jest.fn(async (id: number) => ({ id })),
    criar: jest.fn(async () => ({ id: 9 })),
    definirPermissoes: jest.fn(async (id: number) => ({ id })),
  };

  const prisma = {
    users: {
      findUnique: jest.fn(async ({ where }: any) => usuarios[String(where.id)] ?? null),
      count: jest.fn(async ({ where }: any) => (where.role === 'empresa' && where.released ? 12 : 3)),
    },
    settings: {
      findUnique: jest.fn(async ({ where }: any) =>
        settings.has(where.chave) ? { chave: where.chave, valor: settings.get(where.chave) } : null,
      ),
      upsert: jest.fn(async ({ where, update }: any) => {
        settings.set(where.chave, update.valor);
      }),
    },
  };

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      controllers: [RotasController, LicencaController, AdminUserController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: TokenService, useValue: { renovar: async (t: string) => tokens[t] ?? null } },
        LicencaService,
        { provide: AdminUserService, useValue: contas },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();
    app = modulo.createNestApplication({ logger: false });
    await app.init();
    licenca = modulo.get(LicencaService);
  });

  afterAll(() => app.close());

  beforeEach(() => {
    settings.clear();
    (licenca as any).cache = null;
  });

  const get = (rota: string, token?: string) => {
    const r = request(app.getHttpServer()).get(rota);
    return token ? r.set('Authorization', `Bearer ${token}`) : r;
  };
  const desligar = (...r: string[]) => settings.set(LICENCA_CHAVE, JSON.stringify(r));

  it('sem configuração, todos os recursos ficam ligados (a Social continua igual)', async () => {
    await get('/t/placa').expect(200);
    await get('/t/agenda', 'vendedor').expect(200);
    await get('/t/eu', 'empresa').expect(200);
    expect(Object.values(await licenca.mapa()).every(Boolean)).toBe(true);
  });

  it('rota de recurso desligado responde 403, mesmo pública', async () => {
    desligar(RECURSOS.BUSCA_VEICULO);
    await get('/t/placa').expect(403);
    await get('/t/publica').expect(200);
  });

  it('permissão de recurso desligado dá 403 até para o admin e some da sessão', async () => {
    desligar(RECURSOS.FORCA_CAMPO);
    await get('/t/agenda', 'admin').expect(403);
    await get('/t/agenda', 'vendedor').expect(403);
    const res = await get('/t/pedidos', 'vendedor').expect(200);
    expect(res.body.permissoes).toEqual([PERMISSOES.PEDIDOS_VER]);
  });

  it('perfil sem acesso liberado não usa a sessão; os outros perfis seguem', async () => {
    desligar(RECURSOS.ACESSO_VENDEDOR);
    await get('/t/eu', 'vendedor').expect(403);
    await get('/t/eu', 'empresa').expect(200);
    await get('/t/eu', 'supervisor').expect(200);

    desligar(RECURSOS.ACESSO_CLIENTE);
    (licenca as any).cache = null;
    await get('/t/eu', 'empresa').expect(403);
    await get('/t/eu', 'vendedor').expect(200);
  });

  it('só o admin vê e altera a licença', async () => {
    await get('/admin/licenca', 'supervisor').expect(403);
    await request(app.getHttpServer())
      .put('/admin/licenca')
      .set('Authorization', 'Bearer supervisor')
      .send({ desligados: [RECURSOS.METAS] })
      .expect(403);

    const res = await request(app.getHttpServer())
      .put('/admin/licenca')
      .set('Authorization', 'Bearer admin')
      .send({ desligados: [RECURSOS.BUSCA_VEICULO] })
      .expect(200);
    const placa = res.body.recursos.find((r: any) => r.chave === RECURSOS.BUSCA_VEICULO);
    expect(placa.ligado).toBe(false);
    // Vale na hora, sem reiniciar: o cache é limpo ao salvar.
    await get('/t/placa').expect(403);
  });

  it('diz quantas contas perdem o acesso', async () => {
    const res = await get('/admin/licenca', 'admin').expect(200);
    expect(res.body.contas).toEqual({ acesso_cliente: 12, acesso_vendedor: 3 });
  });

  it('credencial é só do admin, mesmo com todas as permissões marcadas', async () => {
    const antes = usuarios['4'].permissions;
    usuarios['4'].permissions = Object.values(PERMISSOES).map((permission) => ({ permission }));
    await get('/t/credencial').expect(401);
    await get('/t/credencial', 'supervisor').expect(403);
    await get('/t/credencial', 'admin').expect(200);
    usuarios['4'].permissions = antes;
  });

  // Rota nova de integração esquecida com a permissão comum abriria a
  // credencial para o supervisor.
  it('nas configurações, o supervisor só alcança textos e imagens', () => {
    const doSupervisor = (c: any) =>
      Object.getOwnPropertyNames(c.prototype).filter(
        (m) => m !== 'constructor' && Reflect.getMetadata(PERMISSOES_KEY, c.prototype[m]),
      );
    expect(doSupervisor(SettingsController).sort()).toEqual(['remover', 'salvar', 'salvarTextos', 'textos']);
    expect(doSupervisor(MailController)).toEqual([]);
  });

  it('recusa recurso desconhecido', async () => {
    await request(app.getHttpServer())
      .put('/admin/licenca')
      .set('Authorization', 'Bearer admin')
      .send({ desligados: ['inventado'] })
      .expect(400);
  });

  it('valor gravado inválido não desliga nada', () => {
    expect(lerDesligados('{')).toEqual([]);
    expect(lerDesligados('["inventado","metas","metas"]')).toEqual(['metas']);
  });

  it('cada permissão pertence a no máximo um recurso', () => {
    const vistas = CATALOGO_RECURSOS.flatMap((r) => r.permissoes ?? []);
    expect(new Set(vistas).size).toBe(vistas.length);
    expect(new Set(TODOS_RECURSOS).size).toBe(TODOS_RECURSOS.length);
  });

  it('quem gerencia usuários não promove a admin nem altera conta de admin', async () => {
    const srv = app.getHttpServer();
    await request(srv).patch('/admin/users/4').set('Authorization', 'Bearer supervisor').send({ role: 'admin' }).expect(403);
    await request(srv).post('/admin/users').set('Authorization', 'Bearer supervisor')
      .send({ name: 'X', email: 'x@x.com', password: 'Senha!12345', role: 'admin' }).expect((r) => expect([400, 403]).toContain(r.status));
    await request(srv).patch('/admin/users/1').set('Authorization', 'Bearer supervisor').send({ name: 'Outro' }).expect(403);
    await request(srv).put('/admin/users/1/permissions').set('Authorization', 'Bearer supervisor').send({ permissoes: [] }).expect(403);
    expect(contas.atualizar).not.toHaveBeenCalled();
    expect(contas.definirPermissoes).not.toHaveBeenCalled();
    // Conta comum continua editável por quem gerencia usuários.
    await request(srv).patch('/admin/users/2').set('Authorization', 'Bearer supervisor').send({ name: 'Vend' }).expect(200);
  });

  it('sem acesso do vendedor, gestor com vínculo segue no painel mas não vende como vendedor', async () => {
    expect((await get('/t/eu', 'supervisor').expect(200)).body.origemPedido).toBe('vendedor');
    desligar(RECURSOS.ACESSO_VENDEDOR);
    (licenca as any).cache = null;
    const res = await get('/t/eu', 'supervisor').expect(200);
    expect(res.body.origemPedido).toBeNull();
  });

  it('gravação durante uma leitura não deixa o valor antigo no cache', async () => {
    let soltar!: () => void;
    prisma.settings.findUnique.mockImplementationOnce(
      () => new Promise((ok) => (soltar = () => ok(null as any))),
    );
    const leitura = licenca.desligados();
    await licenca.salvar([RECURSOS.METAS]);
    soltar();
    await leitura;
    expect(await licenca.ligado(RECURSOS.METAS)).toBe(false);
  });
});
