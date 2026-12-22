import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { SettingsController } from './settings.controller';
import { ArmazenamentoPainelService } from '../armazenamento/armazenamento-painel.service';
import { ErpPainelService } from '../erp/erp-painel.service';
import { GatewayPainelService } from '../erp-gateway/gateway-painel.service';
import { SettingsService } from './settings.service';
import { CHAVES_DE_ARQUIVO, MARCA } from './settings.catalog';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../checkin/storage.service';
import { NegotiationService } from '../negotiation/negotiation.service';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { SessionGuard } from '../../common/auth/session.guard';
import { TokenService } from '../../common/auth/token.service';
import { PERMISSOES } from '../admin/permissions.catalog';

/**
 * Resposta pública de GET /settings (B2B-17): devolve somente os metadados de
 * imagens usados pela vitrine e pelo painel, sem `contato` (CNPJ, telefone,
 * e-mail, endereço) nem `social`. Textos continuam acessíveis ao admin em
 * `GET /settings/textos` com permissão.
 */
const API_KEY = 'chave-de-teste';
const TOKEN_ADMIN_CONFIG = 'token-config-gerenciar';
const TOKEN_SEM_PERMISSAO = 'token-sem-permissao';

describe('GET /settings e GET /settings/textos (B2B-17)', () => {
  let app: INestApplication;

  const updatedAt = new Date('2026-11-01T10:00:00.000Z');
  const tabelaSettings = [
    {
      chave: 'logo',
      valor: null,
      object_key: 'config/logo-1.png',
      mime: 'image/png',
      bytes: 1234,
      updated_at: updatedAt,
    },
    {
      chave: 'favicon',
      valor: null,
      object_key: 'config/favicon-1.ico',
      mime: 'image/x-icon',
      bytes: 512,
      updated_at: updatedAt,
    },
    {
      chave: 'cnpj',
      valor: '01.784.496/0001-02',
      object_key: null,
      mime: null,
      bytes: null,
      updated_at: updatedAt,
    },
    {
      chave: 'telefone',
      valor: '0800 595 010',
      object_key: null,
      mime: null,
      bytes: null,
      updated_at: updatedAt,
    },
    {
      chave: 'social_instagram',
      valor: 'https://instagram.com/social',
      object_key: null,
      mime: null,
      bytes: null,
      updated_at: updatedAt,
    },
    {
      chave: 'marca_nome',
      valor: 'SV Assistec',
      object_key: null,
      mime: null,
      bytes: null,
      updated_at: updatedAt,
    },
    {
      chave: 'marca_cor_primaria',
      valor: '#e8233a',
      object_key: null,
      mime: null,
      bytes: null,
      updated_at: updatedAt,
    },
    {
      // Gravada por fora do painel: inválida, a loja cai no padrão.
      chave: 'marca_cor_escura',
      valor: 'azul',
      object_key: null,
      mime: null,
      bytes: null,
      updated_at: updatedAt,
    },
    {
      chave: 'marca_chamada',
      valor: '  Entrega em 24h na Grande SP ',
      object_key: null,
      mime: null,
      bytes: null,
      updated_at: updatedAt,
    },
    {
      chave: 'openrouter_api_key',
      valor: 'sk-segredo-nao-pode-sair',
      object_key: null,
      mime: null,
      bytes: null,
      updated_at: updatedAt,
    },
  ];

  const usuarios: Record<string, { id: bigint; permissoes: string[] }> = {
    [TOKEN_ADMIN_CONFIG]: { id: 1n, permissoes: [PERMISSOES.ADMIN_CONFIG_GERENCIAR] },
    [TOKEN_SEM_PERMISSAO]: { id: 2n, permissoes: [] },
  };

  const prisma = {
    settings: {
      findMany: jest.fn(async ({ where }: any = {}) => {
        const chaves: string[] | undefined = where?.chave?.in;
        if (!chaves) return tabelaSettings;
        return tabelaSettings.filter((l) => chaves.includes(l.chave));
      }),
      upsert: jest.fn(async () => ({})),
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    users: {
      findUnique: jest.fn(async ({ where }: any) => {
        const u = Object.values(usuarios).find((x) => x.id === where.id);
        if (!u) return null;
        return {
          id: u.id,
          name: 'Operador',
          email: 'op@exemplo.com',
          role: 'user',
          released: true,
          permissions: u.permissoes.map((permission) => ({ permission })),
          user_integrations: [],
        };
      }),
    },
  };

  const storage = {
    enviar: jest.fn(),
    remover: jest.fn(),
    ler: jest.fn(),
  };

  const tokens = {
    renovar: jest.fn(async (token: string) => {
      const u = usuarios[token];
      return u ? { sid: `sid-${token}`, userId: u.id, codvend: null } : null;
    }),
  };

  beforeAll(async () => {
    process.env.API_KEY = API_KEY;

    const modulo = await Test.createTestingModule({
      controllers: [SettingsController],
      providers: [
        SettingsService,
        { provide: PrismaService, useValue: prisma },
        { provide: StorageService, useValue: storage },
        { provide: ArmazenamentoPainelService, useValue: {} },
        { provide: ErpPainelService, useValue: {} },
        { provide: GatewayPainelService, useValue: {} },
        {
          provide: NegotiationService,
          useValue: { findAtivasPorCodigo: jest.fn(async () => new Map()) },
        },
        { provide: TokenService, useValue: tokens },
        { provide: APP_GUARD, useClass: ApiKeyGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();

    app = modulo.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    prisma.settings.findMany.mockClear();
    prisma.settings.upsert.mockClear();
    prisma.settings.deleteMany.mockClear();
  });

  const http = () => request(app.getHttpServer());

  it('GET /settings sem X-API-KEY responde 401', async () => {
    await http().get('/settings').expect(401);
  });

  it('GET /settings sem sessão responde 200 só com os arquivos usados, sem contato/social/segredos', async () => {
    const res = await http()
      .get('/settings')
      .set('X-API-KEY', API_KEY)
      .expect(200);

    expect(prisma.settings.findMany).toHaveBeenCalledWith({
      where: {
        chave: { in: [...CHAVES_DE_ARQUIVO, ...MARCA.map((m) => m.chave), 'telefone'] },
      },
    });

    const esperadoLogo = {
      url: '/api/settings/logo',
      mime: 'image/png',
      versao: updatedAt.getTime(),
    };

    expect(res.body).toEqual({
      logo: esperadoLogo,
      logo_rodape: null,
      logo_rodape_efetivo: esperadoLogo,
      cabecalho_orcamento: null,
      favicon: {
        url: '/api/settings/favicon',
        mime: 'image/x-icon',
        versao: updatedAt.getTime(),
      },
      marca: {
        nome: 'SV Assistec',
        slogan: null,
        descricao: null,
        cor_primaria: '#E8233A',
        cor_escura: null,
        telefone: '0800 595 010',
        chamada: 'Entrega em 24h na Grande SP',
        chamada_texto: null,
        aviso_topo: null,
        atendimento: null,
      },
      // Sem o serviço de licença no módulo de teste: a loja trata nulo como tudo ligado.
      recursos: null,
    });
    expect(res.body).not.toHaveProperty('contato');
    expect(res.body).not.toHaveProperty('social');
    expect(JSON.stringify(res.body)).not.toContain('01.784.496/0001-02');
    expect(JSON.stringify(res.body)).not.toContain('sk-segredo-nao-pode-sair');
  });

  it('GET /settings/textos continua exigindo sessão (401) e permissão (403 -> 200)', async () => {
    await http().get('/settings/textos').set('X-API-KEY', API_KEY).expect(401);

    await http()
      .get('/settings/textos')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_SEM_PERMISSAO}`)
      .expect(403);

    const res = await http()
      .get('/settings/textos')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_ADMIN_CONFIG}`)
      .expect(200);

    expect(res.body.contato.find((c: any) => c.chave === 'cnpj')?.valor).toBe(
      '01.784.496/0001-02',
    );
    expect(res.body.sociais.find((s: any) => s.chave === 'social_instagram')?.valor).toBe(
      'https://instagram.com/social',
    );
  });

  it('PATCH /settings recusa cor fora do formato sem gravar nada', async () => {
    const res = await http()
      .patch('/settings')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_ADMIN_CONFIG}`)
      .send({ valores: { marca_nome: 'SV Assistec', marca_cor_primaria: 'vermelho' } })
      .expect(400);

    expect(res.body.message).toContain('#RRGGBB');
    expect(prisma.settings.upsert).not.toHaveBeenCalled();
  });

  it('PATCH /settings grava nome e cor da marca; vazio apaga', async () => {
    await http()
      .patch('/settings')
      .set('X-API-KEY', API_KEY)
      .set('Authorization', `Bearer ${TOKEN_ADMIN_CONFIG}`)
      .send({
        valores: { marca_nome: ' SV Assistec ', marca_cor_primaria: '#E8233A', marca_slogan: '' },
      })
      .expect(200);

    expect(prisma.settings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { chave: 'marca_nome' }, create: { chave: 'marca_nome', valor: 'SV Assistec' } }),
    );
    expect(prisma.settings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { chave: 'marca_cor_primaria' } }),
    );
    expect(prisma.settings.deleteMany).toHaveBeenCalledWith({ where: { chave: 'marca_slogan' } });
  });
});
