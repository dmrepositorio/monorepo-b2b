import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { MERCADOPAGO_CHAVES } from './settings.catalog';

/**
 * Testes das configurações do Mercado Pago no admin (B2B-10):
 * - precedência painel (Postgres) > .env;
 * - segredos nunca retornados em claro no GET;
 * - chaves MP fora das rotas públicas (`publicas()` e `textos()`);
 * - validação de CODTIPVENDA ativo no ERP (módulo negotiation) e limpeza;
 * - disponibilidade de meios (`meios_disponiveis`).
 */

function criarBancoSettings(inicial: Record<string, string> = {}) {
  const mapa = new Map<string, { chave: string; valor: string | null; object_key: string | null; mime: string | null; updated_at: Date }>();
  for (const [k, v] of Object.entries(inicial)) {
    mapa.set(k, { chave: k, valor: v, object_key: null, mime: null, updated_at: new Date() });
  }

  const prisma = {
    settings: {
      findMany: jest.fn(async (args?: { where?: { chave?: { in?: string[] } } }) => {
        const filtro = args?.where?.chave?.in;
        const todas = [...mapa.values()];
        return filtro ? todas.filter((l) => filtro.includes(l.chave)) : todas;
      }),
      findUnique: jest.fn(async ({ where }: { where: { chave: string } }) => {
        return mapa.get(where.chave) ?? null;
      }),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const atual = mapa.get(where.chave);
        const novo = atual
          ? { ...atual, ...update }
          : { chave: create.chave, valor: create.valor ?? null, object_key: null, mime: null, updated_at: new Date() };
        mapa.set(where.chave, novo);
        return novo;
      }),
      deleteMany: jest.fn(async ({ where }: { where: { chave: string } }) => {
        const existia = mapa.delete(where.chave);
        return { count: existia ? 1 : 0 };
      }),
    },
  };

  const storage = {} as any;
  const negotiations = {
    findAtivasPorCodigo: jest.fn(async () => new Map([
      [101, { codtipvenda: 101, descricao: 'MP CARTAO', taxajuro: 0, tiptaxa: null, tipjuro: null, vlrmaxvenda: null }],
      [102, { codtipvenda: 102, descricao: 'MP PIX', taxajuro: 0, tiptaxa: null, tipjuro: null, vlrmaxvenda: null }],
      [103, { codtipvenda: 103, descricao: 'MP BOLETO', taxajuro: 0, tiptaxa: null, tipjuro: null, vlrmaxvenda: null }],
    ])),
  };

  const service = new SettingsService(prisma as any, storage, negotiations as any);
  return { service, prisma, negotiations, mapa };
}

describe('SettingsService — Mercado Pago (B2B-10)', () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    delete process.env.MERCADOPAGO_ACCESS_TOKEN;
    delete process.env.MERCADOPAGO_PUBLIC_KEY;
    delete process.env.MERCADOPAGO_WEBHOOK_SECRET;
    delete process.env.MERCADOPAGO_CODTIPVENDA_CARTAO;
    delete process.env.MERCADOPAGO_CODTIPVENDA_PIX;
    delete process.env.MERCADOPAGO_CODTIPVENDA_BOLETO;
  });

  afterAll(() => {
    process.env = envBackup;
  });

  it('nunca expõe access_token ou webhook_secret em claro no GET admin nem em publicas()/textos()', async () => {
    const segredoToken = 'APP_USR-mock-access-token-secret-9876';
    const segredoWebhook = 'whsec-mock-signature-secret-4321';

    const { service } = criarBancoSettings({
      [MERCADOPAGO_CHAVES.access_token]: segredoToken,
      [MERCADOPAGO_CHAVES.public_key]: 'APP_USR-mock-public-key',
      [MERCADOPAGO_CHAVES.webhook_secret]: segredoWebhook,
      [MERCADOPAGO_CHAVES.codtipvenda_pix]: '102',
    });

    const respostaAdmin = await service.mercadoPago();
    const jsonAdmin = JSON.stringify(respostaAdmin);

    expect(jsonAdmin).not.toContain(segredoToken);
    expect(jsonAdmin).not.toContain(segredoWebhook);
    expect(respostaAdmin).toEqual({
      access_token_configurado: true,
      access_token_final: '…9876',
      access_token_origem: 'painel',
      public_key: 'APP_USR-mock-public-key',
      public_key_origem: 'painel',
      webhook_secret_configurado: true,
      webhook_secret_final: '…4321',
      webhook_secret_origem: 'painel',
      codtipvenda_cartao: null,
      codtipvenda_pix: 102,
      codtipvenda_boleto: null,
      meios_disponiveis: {
        cartao: false,
        pix: true,
        boleto: false,
      },
    });

    const publicas = JSON.stringify(await service.publicas());
    const textos = JSON.stringify(await service.textos());
    expect(publicas).not.toContain(segredoToken);
    expect(publicas).not.toContain(segredoWebhook);
    expect(publicas).not.toContain('mercadopago');
    expect(textos).not.toContain('mercadopago');
  });

  it('dá prioridade ao painel (Postgres) sobre .env e usa .env como fallback', async () => {
    process.env.MERCADOPAGO_ACCESS_TOKEN = 'env-token-1111';
    process.env.MERCADOPAGO_PUBLIC_KEY = 'env-pub-key';
    process.env.MERCADOPAGO_WEBHOOK_SECRET = 'env-whsec-2222';
    process.env.MERCADOPAGO_CODTIPVENDA_PIX = '102';

    const { service } = criarBancoSettings({
      [MERCADOPAGO_CHAVES.access_token]: 'painel-token-9999',
    });

    const cred = await service.credenciaisMercadoPago();
    expect(cred.access_token).toBe('painel-token-9999');
    expect(cred.access_token_origem).toBe('painel');
    expect(cred.public_key).toBe('env-pub-key');
    expect(cred.public_key_origem).toBe('env');
    expect(cred.webhook_secret).toBe('env-whsec-2222');
    expect(cred.webhook_secret_origem).toBe('env');
    expect(cred.codtipvenda_pix).toBe(102);
    expect(cred.meios_disponiveis).toEqual({
      cartao: false,
      pix: true,
      boleto: false,
    });
  });

  it('sem CODTIPVENDA configurado ou sem credenciais obrigatórias, devolve meio indisponível (false)', async () => {
    const { service } = criarBancoSettings({
      [MERCADOPAGO_CHAVES.access_token]: 'painel-token-9999',
      [MERCADOPAGO_CHAVES.webhook_secret]: 'painel-whsec-8888',
      // Sem public_key e sem codtipvenda_boleto
      [MERCADOPAGO_CHAVES.codtipvenda_cartao]: '101',
      [MERCADOPAGO_CHAVES.codtipvenda_pix]: '102',
    });

    const cred = await service.credenciaisMercadoPago();
    expect(cred.meios_disponiveis).toEqual({
      cartao: false, // falta public_key
      pix: true,
      boleto: false, // falta codtipvenda_boleto
    });

    expect(await service.codtipvendaMercadoPago('cartao')).toBeNull();
    expect(await service.codtipvendaMercadoPago('pix')).toBe(102);
    expect(await service.codtipvendaMercadoPago('boleto')).toBeNull();
  });

  it('valida CODTIPVENDA ativo no ERP ao salvar e recusa código inexistente/inativo sem gravar nada', async () => {
    const { service, prisma, negotiations } = criarBancoSettings();

    await expect(
      service.salvarMercadoPago({
        access_token: 'novo-token-1234',
        codtipvenda_cartao: 999, // não existe no mock de ativas
      }),
    ).rejects.toThrow(BadRequestException);

    expect(negotiations.findAtivasPorCodigo).toHaveBeenCalledTimes(1);
    expect(prisma.settings.upsert).not.toHaveBeenCalled();
  });

  it('salva credenciais e CODTIPVENDA válidos e permite limpar CODTIPVENDA para desligar o meio', async () => {
    const { service, negotiations } = criarBancoSettings();

    const salvo = await service.salvarMercadoPago({
      access_token: 'token-painel-5555',
      public_key: 'pub-painel',
      webhook_secret: 'whsec-painel-6666',
      codtipvenda_cartao: 101,
      codtipvenda_pix: 102,
      codtipvenda_boleto: 103,
    });

    expect(salvo.meios_disponiveis).toEqual({
      cartao: true,
      pix: true,
      boleto: true,
    });

    // Limpar boleto desliga o meio sem precisar consultar o ERP novamente.
    negotiations.findAtivasPorCodigo.mockClear();
    const aposLimpar = await service.salvarMercadoPago({
      codtipvenda_boleto: null,
    });

    expect(negotiations.findAtivasPorCodigo).not.toHaveBeenCalled();
    expect(aposLimpar.codtipvenda_boleto).toBeNull();
    expect(aposLimpar.meios_disponiveis).toEqual({
      cartao: true,
      pix: true,
      boleto: false,
    });
    // Segredos não enviados são preservados.
    expect(aposLimpar.access_token_configurado).toBe(true);
    expect(aposLimpar.webhook_secret_configurado).toBe(true);
  });
});
