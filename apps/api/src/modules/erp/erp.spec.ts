import { BadRequestException } from '@nestjs/common';
import {
  _reiniciarErpParaTeste,
  aoMudarConexaoErp,
  conexaoErp,
  empresaPadraoErp,
  normalizarUrlErp,
} from './erp-config.store';
import { ERP, ErpPainelService } from './erp-painel.service';

function prismaFalso(inicial: Record<string, string> = {}) {
  const tabela = new Map(Object.entries(inicial));
  return {
    tabela,
    settings: {
      findMany: jest.fn(async ({ where }: any) =>
        [...tabela.entries()]
          .filter(([chave]) => where.chave.in.includes(chave))
          .map(([chave, valor]) => ({ chave, valor })),
      ),
      upsert: jest.fn(async ({ where, create }: any) => {
        tabela.set(where.chave, create.valor);
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        tabela.delete(where.chave);
      }),
    },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
}

function sankhyaFalso(resposta: any = { session: 'sess-1', invalidCredentials: false }) {
  return {
    loginSuspenso: false,
    login: jest.fn(async (..._a: unknown[]) => resposta),
    liberarLicenca: jest.fn(),
    queryFirst: jest.fn(async (_sql: string) => ({ nome: 'EMPRESA TESTE' })),
  };
}

const ENV = { ...process.env };
const URL_HML = 'http://erp.exemplo.com:8380/mge/service.sbr';

beforeEach(() => {
  _reiniciarErpParaTeste();
  delete process.env.API_SANKHYA_URL;
  delete process.env.SANKHYA_USERNAME;
  delete process.env.SANKHYA_PASSWORD;
  delete process.env.EMPRESA_PADRAO_CODEMP;
});
afterAll(() => {
  process.env = ENV;
  _reiniciarErpParaTeste();
});

async function montar(inicial: Record<string, string> = {}, sankhya = sankhyaFalso()) {
  const prisma = prismaFalso(inicial);
  const svc = new ErpPainelService(prisma as any, sankhya as any);
  await svc.carregar();
  return { prisma, sankhya, svc };
}

const PAINEL_HML = {
  [ERP.url]: URL_HML,
  [ERP.usuario]: 'TECNICO',
  [ERP.senha]: 'senha-certa',
  [ERP.ambiente]: 'homologacao',
};

describe('endereço do ERP', () => {
  it('aceita servidor, /mge ou /mge/service.sbr', () => {
    expect(normalizarUrlErp('http://erp.exemplo.com:8380')).toBe(URL_HML);
    expect(normalizarUrlErp('http://erp.exemplo.com:8380/mge/')).toBe(URL_HML);
    expect(normalizarUrlErp(' http://erp.exemplo.com:8380/mge/service.sbr ')).toBe(URL_HML);
    expect(normalizarUrlErp('erp.exemplo.com:8380')).toBeNull();
    expect(normalizarUrlErp('http://erp.exemplo.com/outra')).toBeNull();
  });
});

describe('origem da conexão', () => {
  it('sem painel, vale o .env; empresa padrão cai em 1', async () => {
    process.env.API_SANKHYA_URL = URL_HML;
    process.env.SANKHYA_USERNAME = 'ENV';
    process.env.SANKHYA_PASSWORD = 'x';
    await montar();
    expect(conexaoErp()).toMatchObject({ origem: 'env', usuario: 'ENV' });
    expect(empresaPadraoErp()).toBe(1);
  });

  it('o painel manda na conexão e na empresa', async () => {
    process.env.API_SANKHYA_URL = 'http://outro:1/mge/service.sbr';
    process.env.EMPRESA_PADRAO_CODEMP = '3';
    await montar({ ...PAINEL_HML, [ERP.codemp]: '7' });
    expect(conexaoErp()).toMatchObject({ origem: 'painel', url: URL_HML, usuario: 'TECNICO' });
    expect(empresaPadraoErp()).toBe(7);
  });

  it('avisa o SankhyaService só quando a conexão muda', async () => {
    const aviso = jest.fn();
    aoMudarConexaoErp(aviso);
    const { svc } = await montar(PAINEL_HML);
    expect(aviso).toHaveBeenCalledTimes(1);
    await svc.salvar({ codemp: 5 });
    expect(aviso).toHaveBeenCalledTimes(1);
  });
});

describe('ErpPainelService.salvar', () => {
  it('nunca devolve a senha', async () => {
    const { svc } = await montar(PAINEL_HML);
    const v = svc.ver();
    expect(v).toMatchObject({ origem: 'painel', usuario: 'TECNICO', senha_configurada: true });
    expect(JSON.stringify(v)).not.toContain('senha-certa');
  });

  it('testa um login antes de gravar e libera a licença do teste', async () => {
    const { svc, sankhya, prisma } = await montar();
    await svc.salvar({
      url: 'http://erp.exemplo.com:8380/mge',
      usuario: 'TECNICO',
      senha: 'senha-certa',
      ambiente: 'homologacao',
    });
    expect(sankhya.login).toHaveBeenCalledTimes(1);
    expect(sankhya.login).toHaveBeenCalledWith('TECNICO', 'senha-certa', URL_HML);
    expect(prisma.tabela.get(ERP.url)).toBe(URL_HML);
    expect(sankhya.liberarLicenca).toHaveBeenCalledWith('sess-1', 'TECNICO');
    expect(conexaoErp().origem).toBe('painel');
  });

  it('senha recusada não grava nada e não tenta de novo a mesma', async () => {
    const sankhya = sankhyaFalso({ session: null, invalidCredentials: true, motivo: 'Senha inválida' });
    const { svc, prisma } = await montar({}, sankhya);
    const dados = { url: URL_HML, usuario: 'TECNICO', senha: 'errada', ambiente: 'homologacao' as const };

    await expect(svc.salvar(dados)).rejects.toThrow(/recusou o login: Senha inválida/);
    await expect(svc.salvar(dados)).rejects.toThrow(/já foi recusada/);
    expect(sankhya.login).toHaveBeenCalledTimes(1);
    expect(prisma.tabela.size).toBe(0);
  });

  it('ERP fora do ar não grava', async () => {
    const sankhya = sankhyaFalso({ session: null, invalidCredentials: false, indisponivel: true });
    const { svc, prisma } = await montar({}, sankhya);
    await expect(
      svc.salvar({ url: URL_HML, usuario: 'T', senha: 's', ambiente: 'homologacao' }),
    ).rejects.toThrow(/não respondeu/);
    expect(prisma.tabela.size).toBe(0);
  });

  it('produção exige digitar PRODUCAO, antes de qualquer login', async () => {
    const { svc, sankhya } = await montar();
    const dados = { url: URL_HML, usuario: 'T', senha: 's', ambiente: 'producao' as const };
    await expect(svc.salvar(dados)).rejects.toThrow(/REAIS/);
    expect(sankhya.login).not.toHaveBeenCalled();
    await svc.salvar({ ...dados, confirmar: 'PRODUCAO' });
    expect(sankhya.login).toHaveBeenCalledTimes(1);
  });

  it('gravar sem mudar a conexão não faz login', async () => {
    const { svc, sankhya } = await montar(PAINEL_HML);
    await svc.salvar({ url: URL_HML, usuario: 'TECNICO', ambiente: 'homologacao', codemp: 2 });
    expect(sankhya.login).not.toHaveBeenCalled();
    expect(empresaPadraoErp()).toBe(2);
  });

  it('senha vazia com usuário novo é recusada', async () => {
    const { svc } = await montar(PAINEL_HML);
    await expect(
      svc.salvar({ url: URL_HML, usuario: 'OUTRO', ambiente: 'homologacao' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('endereço vazio volta ao .env', async () => {
    process.env.API_SANKHYA_URL = 'http://env:1/mge/service.sbr';
    const { svc, prisma } = await montar(PAINEL_HML);
    await svc.salvar({ url: '' });
    expect(prisma.tabela.has(ERP.senha)).toBe(false);
    expect(conexaoErp().origem).toBe('env');
  });

  it('recusa código de empresa inválido', async () => {
    const { svc } = await montar();
    await expect(svc.salvar({ codemp: 0 })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('ErpPainelService.testar', () => {
  it('confere a empresa padrão no ERP', async () => {
    const { svc, sankhya } = await montar({ ...PAINEL_HML, [ERP.codemp]: '2' });
    const r = await svc.testar();
    expect(r).toEqual({ ok: true, empresa: { codemp: 2, nome: 'EMPRESA TESTE' }, erro: null });
    expect(sankhya.queryFirst.mock.calls[0][0]).toContain('CODEMP = 2');
  });

  it('login suspenso não chama o ERP', async () => {
    const sankhya = { ...sankhyaFalso(), loginSuspenso: true };
    const { svc } = await montar(PAINEL_HML, sankhya);
    const r = await svc.testar();
    expect(r.ok).toBe(false);
    expect(sankhya.queryFirst).not.toHaveBeenCalled();
  });
});
