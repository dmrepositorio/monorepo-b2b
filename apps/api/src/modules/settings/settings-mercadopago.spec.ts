import 'reflect-metadata';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { MERCADOPAGO_CHAVES } from './settings.catalog';

/**
 * Testes das configurações do Mercado Pago no admin (B2B-10 — Rodada 3):
 * - T1: chave geral `mercadopago_ativo` (desligada por padrão; sem fallback em env);
 * - T2: `mercadopago_modo` ('teste' padrão; PATCH 'producao' = 409; runtime 'producao' indisponível);
 * - T3: credenciais de teste em campos próprios, nunca em claro no GET, sem fallback em env;
 * - T4: `mercadopago_cnpj_teste` valida 14 dígitos e dígitos verificadores; vazio = ninguém vê;
 * - T6: em modo teste não exige CODTIPVENDA; sem fallback em env para CODTIPVENDA;
 * - D11: credenciais de produção mantêm precedência painel > .env;
 * - F4: `codtipvendasMercadoPagoConfigurados()` vale com a chave ligada ou desligada.
 */

const CNPJ_TESTE_EXEMPLO = '22.740.455/0001-86';
const CNPJ_TESTE_DIGITOS = '22740455000186';

function criarBancoSettings(inicial: Record<string, string> = {}) {
  const mapa = new Map<
    string,
    {
      chave: string;
      valor: string | null;
      object_key: string | null;
      mime: string | null;
      updated_at: Date;
    }
  >();
  for (const [k, v] of Object.entries(inicial)) {
    mapa.set(k, {
      chave: k,
      valor: v,
      object_key: null,
      mime: null,
      updated_at: new Date(),
    });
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
          : {
              chave: create.chave,
              valor: create.valor ?? null,
              object_key: null,
              mime: null,
              updated_at: new Date(),
            };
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
    findAtivasPorCodigo: jest.fn(
      async () =>
        new Map([
          [
            101,
            {
              codtipvenda: 101,
              descricao: 'MP CARTAO',
              taxajuro: 0,
              tiptaxa: null,
              tipjuro: null,
              vlrmaxvenda: null,
            },
          ],
          [
            102,
            {
              codtipvenda: 102,
              descricao: 'MP PIX',
              taxajuro: 0,
              tiptaxa: null,
              tipjuro: null,
              vlrmaxvenda: null,
            },
          ],
          [
            103,
            {
              codtipvenda: 103,
              descricao: 'MP BOLETO',
              taxajuro: 0,
              tiptaxa: null,
              tipjuro: null,
              vlrmaxvenda: null,
            },
          ],
        ]),
    ),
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
    delete process.env.MERCADOPAGO_ATIVO;
    delete process.env.MERCADOPAGO_MODO;
    delete process.env.MERCADOPAGO_CNPJ_TESTE;
    delete process.env.MERCADOPAGO_TESTE_ACCESS_TOKEN;
    delete process.env.MERCADOPAGO_TESTE_PUBLIC_KEY;
    delete process.env.MERCADOPAGO_TESTE_WEBHOOK_SECRET;
  });

  afterAll(() => {
    process.env = envBackup;
  });

  it('T1/T2: padrão sem settings é ativo=false, modo=teste, cnpj_teste=null e todos os meios false (sem fallback em env)', async () => {
    process.env.MERCADOPAGO_ATIVO = 'S';
    process.env.MERCADOPAGO_MODO = 'producao';
    process.env.MERCADOPAGO_CNPJ_TESTE = CNPJ_TESTE_DIGITOS;
    process.env.MERCADOPAGO_TESTE_ACCESS_TOKEN = 'TEST-env-ignorado';
    process.env.MERCADOPAGO_TESTE_PUBLIC_KEY = 'TEST-pub-ignorado';
    process.env.MERCADOPAGO_TESTE_WEBHOOK_SECRET = 'TEST-wh-ignorado';
    process.env.MERCADOPAGO_CODTIPVENDA_PIX = '102';

    const { service } = criarBancoSettings();
    const resp = await service.mercadoPago();

    expect(resp.ativo).toBe(false);
    expect(resp.modo).toBe('teste');
    expect(resp.cnpj_teste).toBeNull();
    expect(resp.teste_access_token_configurado).toBe(false);
    expect(resp.teste_public_key).toBeNull();
    expect(resp.teste_webhook_secret_configurado).toBe(false);
    expect(resp.codtipvenda_pix).toBeNull(); // T6: sem fallback em env para CODTIPVENDA
    expect(resp.meios_disponiveis).toEqual({
      cartao: false,
      pix: false,
      boleto: false,
    });
  });

  it('T3: nunca expõe segredos (teste ou produção) em claro no GET admin nem em publicas()/textos()', async () => {
    const segredoProdToken = 'APP_USR-mock-access-token-secret-9876';
    const segredoProdWebhook = 'whsec-mock-signature-secret-4321';
    const segredoTesteToken = 'TEST-mock-access-token-secret-7777';
    const segredoTesteWebhook = 'whsec-teste-signature-secret-8888';

    const { service } = criarBancoSettings({
      [MERCADOPAGO_CHAVES.ativo]: 'S',
      [MERCADOPAGO_CHAVES.modo]: 'teste',
      [MERCADOPAGO_CHAVES.cnpj_teste]: CNPJ_TESTE_DIGITOS,
      [MERCADOPAGO_CHAVES.teste_access_token]: segredoTesteToken,
      [MERCADOPAGO_CHAVES.teste_public_key]: 'TEST-mock-public-key',
      [MERCADOPAGO_CHAVES.teste_webhook_secret]: segredoTesteWebhook,
      [MERCADOPAGO_CHAVES.access_token]: segredoProdToken,
      [MERCADOPAGO_CHAVES.public_key]: 'APP_USR-mock-public-key',
      [MERCADOPAGO_CHAVES.webhook_secret]: segredoProdWebhook,
      [MERCADOPAGO_CHAVES.codtipvenda_pix]: '102',
    });

    const respostaAdmin = await service.mercadoPago();
    const jsonAdmin = JSON.stringify(respostaAdmin);

    expect(jsonAdmin).not.toContain(segredoProdToken);
    expect(jsonAdmin).not.toContain(segredoProdWebhook);
    expect(jsonAdmin).not.toContain(segredoTesteToken);
    expect(jsonAdmin).not.toContain(segredoTesteWebhook);

    expect(respostaAdmin).toEqual({
      ativo: true,
      liberado_licenca: true,
      modo: 'teste',
      cnpj_teste: CNPJ_TESTE_DIGITOS,
      teste_access_token_configurado: true,
      teste_access_token_final: '…7777',
      teste_public_key: 'TEST-mock-public-key',
      teste_webhook_secret_configurado: true,
      teste_webhook_secret_final: '…8888',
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
      // T6: em modo teste basta ativo + 3 credenciais de teste + cnpj_teste (sem exigir CODTIPVENDA)
      meios_disponiveis: {
        cartao: true,
        pix: true,
        boleto: true,
      },
    });

    const publicas = JSON.stringify(await service.publicas());
    const textos = JSON.stringify(await service.textos());
    expect(publicas).not.toContain(segredoProdToken);
    expect(publicas).not.toContain(segredoTesteToken);
    expect(publicas).not.toContain('mercadopago');
    expect(textos).not.toContain('mercadopago');
  });

  it('T2: PATCH com modo="producao" devolve 409 "modo produção ainda não liberado" sem salvar nada', async () => {
    const { service, prisma } = criarBancoSettings();

    await expect(
      service.salvarMercadoPago({
        ativo: true,
        modo: 'producao',
      }),
    ).rejects.toThrow(new ConflictException('modo produção ainda não liberado'));

    expect(prisma.settings.upsert).not.toHaveBeenCalled();
  });

  it('T2: em runtime, modo="producao" salvo no banco mantém meios indisponíveis', async () => {
    const { service } = criarBancoSettings({
      [MERCADOPAGO_CHAVES.ativo]: 'S',
      [MERCADOPAGO_CHAVES.modo]: 'producao',
      [MERCADOPAGO_CHAVES.access_token]: 'prod-token-9999',
      [MERCADOPAGO_CHAVES.public_key]: 'prod-pub',
      [MERCADOPAGO_CHAVES.webhook_secret]: 'prod-whsec-8888',
      [MERCADOPAGO_CHAVES.codtipvenda_cartao]: '101',
      [MERCADOPAGO_CHAVES.codtipvenda_pix]: '102',
      [MERCADOPAGO_CHAVES.codtipvenda_boleto]: '103',
    });

    const cred = await service.credenciaisMercadoPago();
    expect(cred.modo).toBe('producao');
    expect(cred.meios_disponiveis).toEqual({
      cartao: false,
      pix: false,
      boleto: false,
    });
    expect(await service.codtipvendaMercadoPago('pix')).toBeNull();
  });

  it('T4/T3: salva configurações de modo teste, valida dígitos verificadores do CNPJ e suporta limpar segredos de teste', async () => {
    const { service } = criarBancoSettings();

    await expect(
      service.salvarMercadoPago({ cnpj_teste: '22.740.455/0001-00' }),
    ).rejects.toThrow(BadRequestException);

    const salvo = await service.salvarMercadoPago({
      ativo: true,
      modo: 'teste',
      cnpj_teste: CNPJ_TESTE_EXEMPLO,
      teste_access_token: 'TEST-token-1234',
      teste_public_key: 'TEST-pub-key',
      teste_webhook_secret: 'TEST-whsec-5678',
    });

    expect(salvo.ativo).toBe(true);
    expect(salvo.modo).toBe('teste');
    expect(salvo.cnpj_teste).toBe(CNPJ_TESTE_DIGITOS);
    expect(salvo.teste_access_token_configurado).toBe(true);
    expect(salvo.teste_access_token_final).toBe('…1234');
    expect(salvo.teste_public_key).toBe('TEST-pub-key');
    expect(salvo.teste_webhook_secret_configurado).toBe(true);
    expect(salvo.teste_webhook_secret_final).toBe('…5678');
    expect(salvo.meios_disponiveis).toEqual({
      cartao: true,
      pix: true,
      boleto: true,
    });

    // Vazio no PATCH não apaga segredos de teste.
    const aposVazio = await service.salvarMercadoPago({
      teste_access_token: '',
      teste_webhook_secret: '   ',
    });
    expect(aposVazio.teste_access_token_configurado).toBe(true);
    expect(aposVazio.teste_webhook_secret_configurado).toBe(true);

    // limpar_teste_* apaga e desliga os meios de teste.
    const aposLimpar = await service.salvarMercadoPago({
      limpar_teste_access_token: true,
      limpar_teste_webhook_secret: true,
    });
    expect(aposLimpar.teste_access_token_configurado).toBe(false);
    expect(aposLimpar.teste_access_token_final).toBeNull();
    expect(aposLimpar.teste_webhook_secret_configurado).toBe(false);
    expect(aposLimpar.meios_disponiveis).toEqual({
      cartao: false,
      pix: false,
      boleto: false,
    });
  });

  it('D11/T6: credenciais de produção dão prioridade ao painel sobre .env, mas CODTIPVENDA não tem fallback em .env', async () => {
    process.env.MERCADOPAGO_ACCESS_TOKEN = 'env-token-1111';
    process.env.MERCADOPAGO_PUBLIC_KEY = 'env-pub-key';
    process.env.MERCADOPAGO_WEBHOOK_SECRET = 'env-whsec-2222';
    process.env.MERCADOPAGO_CODTIPVENDA_PIX = '102'; // T6: deve ser ignorado!

    const { service } = criarBancoSettings({
      [MERCADOPAGO_CHAVES.ativo]: 'S',
      [MERCADOPAGO_CHAVES.modo]: 'producao',
      [MERCADOPAGO_CHAVES.access_token]: 'painel-token-9999',
      [MERCADOPAGO_CHAVES.codtipvenda_cartao]: '101',
    });
    jest.spyOn(service, 'modoProducaoLiberado').mockReturnValue(true);

    const cred = await service.credenciaisMercadoPago();
    expect(cred.access_token).toBe('painel-token-9999');
    expect(cred.access_token_origem).toBe('painel');
    expect(cred.public_key).toBe('env-pub-key');
    expect(cred.public_key_origem).toBe('env');
    expect(cred.webhook_secret).toBe('env-whsec-2222');
    expect(cred.webhook_secret_origem).toBe('env');
    expect(cred.codtipvenda_cartao).toBe(101);
    expect(cred.codtipvenda_pix).toBeNull();
    expect(cred.meios_disponiveis).toEqual({
      cartao: true,
      pix: false,
      boleto: false,
    });
  });

  it('R3/D5: no ramo produção (simulado com mock), sem CODTIPVENDA ou sem public_key o meio fica false', async () => {
    const { service } = criarBancoSettings({
      [MERCADOPAGO_CHAVES.ativo]: 'S',
      [MERCADOPAGO_CHAVES.modo]: 'producao',
      [MERCADOPAGO_CHAVES.access_token]: 'painel-token-9999',
      [MERCADOPAGO_CHAVES.webhook_secret]: 'painel-whsec-8888',
      // Sem public_key e sem codtipvenda_boleto
      [MERCADOPAGO_CHAVES.codtipvenda_cartao]: '101',
      [MERCADOPAGO_CHAVES.codtipvenda_pix]: '102',
    });
    jest.spyOn(service, 'modoProducaoLiberado').mockReturnValue(true);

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

  it('salva credenciais e CODTIPVENDA válidos e permite limpar CODTIPVENDA sem consultar ERP', async () => {
    const { service, negotiations } = criarBancoSettings({
      [MERCADOPAGO_CHAVES.ativo]: 'S',
      [MERCADOPAGO_CHAVES.modo]: 'producao',
    });
    jest.spyOn(service, 'modoProducaoLiberado').mockReturnValue(true);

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

  it('F4: codtipvendasMercadoPagoConfigurados() devolve CODTIPVENDA mesmo com mercadopago_ativo desligada', async () => {
    const { service } = criarBancoSettings({
      // mercadopago_ativo ausente (desligada!)
      [MERCADOPAGO_CHAVES.codtipvenda_cartao]: '101',
      [MERCADOPAGO_CHAVES.codtipvenda_pix]: '102',
    });

    const codigos = await service.codtipvendasMercadoPagoConfigurados();
    expect(codigos.has(101)).toBe(true);
    expect(codigos.has(102)).toBe(true);
    expect(codigos.has(103)).toBe(false);
  });

  it('licença sem pagamento online: o meio fica indisponível, mas o painel vê o que está gravado', async () => {
    const { service } = criarBancoSettings({ [MERCADOPAGO_CHAVES.ativo]: 'S' });
    (service as any).licenca = { ligado: async () => false };
    expect((await service.credenciaisMercadoPago()).ativo).toBe(false);
    const painel = await service.mercadoPago();
    // O formulário reenvia `ativo`: devolver o efetivo apagaria a chave gravada.
    expect(painel.ativo).toBe(true);
    expect(painel.liberado_licenca).toBe(false);
  });
});
