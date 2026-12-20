import { BadRequestException } from '@nestjs/common';
import { GatewayError } from '../erp-gateway/gateway.client';
import { _reiniciarErpParaTeste, empresaPadraoErp } from './erp-config.store';
import { ERP, ErpPainelService } from './erp-painel.service';

function prismaFalso(inicial: Record<string, string> = {}) {
  const tabela = new Map(Object.entries(inicial));
  return {
    tabela,
    settings: {
      findUnique: jest.fn(async ({ where }: any) =>
        tabela.has(where.chave) ? { chave: where.chave, valor: tabela.get(where.chave) } : null,
      ),
      upsert: jest.fn(async ({ where, create }: any) => {
        tabela.set(where.chave, create.valor);
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        tabela.delete(where.chave);
      }),
    },
  };
}

function comercialFalso(codemps = [1, 2, 7]) {
  return {
    empresas: jest.fn(async () =>
      codemps.map((codemp) => ({ codemp, nomefantasia: `EMP ${codemp}`, razaosocial: null, cgc: null })),
    ),
  };
}

const ENV = { ...process.env };

beforeEach(() => {
  _reiniciarErpParaTeste();
  delete process.env.EMPRESA_PADRAO_CODEMP;
});
afterAll(() => {
  process.env = ENV;
  _reiniciarErpParaTeste();
});

async function montar(inicial: Record<string, string> = {}, comercial = comercialFalso()) {
  const prisma = prismaFalso(inicial);
  const svc = new ErpPainelService(prisma as any, comercial as any);
  await svc.carregar();
  return { prisma, comercial, svc };
}

describe('empresa padrão: origem', () => {
  it('sem painel nem .env, vale 1; GET devolve null', async () => {
    const { svc } = await montar();
    expect(empresaPadraoErp()).toBe(1);
    expect(svc.ver()).toEqual({ codemp: null });
  });

  it('sem painel, vale o .env', async () => {
    process.env.EMPRESA_PADRAO_CODEMP = '3';
    await montar();
    expect(empresaPadraoErp()).toBe(3);
  });

  it('o painel manda sobre o .env', async () => {
    process.env.EMPRESA_PADRAO_CODEMP = '3';
    const { svc } = await montar({ [ERP.codemp]: '7' });
    expect(empresaPadraoErp()).toBe(7);
    expect(svc.ver()).toEqual({ codemp: 7 });
  });
});

describe('ErpPainelService.salvar', () => {
  it('confere a empresa no ERP (Gateway) antes de gravar', async () => {
    const { svc, prisma, comercial } = await montar();
    await expect(svc.salvar({ codemp: 2 })).resolves.toEqual({ codemp: 2 });
    expect(comercial.empresas).toHaveBeenCalledTimes(1);
    expect(prisma.tabela.get(ERP.codemp)).toBe('2');
    expect(empresaPadraoErp()).toBe(2);
  });

  it('empresa que não existe no ERP é recusada e nada é gravado', async () => {
    const { svc, prisma } = await montar();
    await expect(svc.salvar({ codemp: 99 })).rejects.toThrow(/empresa 99 não existe/);
    expect(prisma.settings.upsert).not.toHaveBeenCalled();
    expect(empresaPadraoErp()).toBe(1);
  });

  it('falha do Gateway sobe sem gravar', async () => {
    const comercial = {
      empresas: jest.fn(async () => {
        throw new GatewayError(0, 'SEM_RESPOSTA', null, 'timeout');
      }),
    };
    const { svc, prisma } = await montar({}, comercial as any);
    await expect(svc.salvar({ codemp: 2 })).rejects.toBeInstanceOf(GatewayError);
    expect(prisma.tabela.size).toBe(0);
  });

  it('null apaga a do painel sem consultar o ERP', async () => {
    process.env.EMPRESA_PADRAO_CODEMP = '3';
    const { svc, prisma, comercial } = await montar({ [ERP.codemp]: '7' });
    await expect(svc.salvar({ codemp: null })).resolves.toEqual({ codemp: null });
    expect(comercial.empresas).not.toHaveBeenCalled();
    expect(prisma.tabela.has(ERP.codemp)).toBe(false);
    expect(empresaPadraoErp()).toBe(3);
  });

  it('recusa código inválido sem consultar o ERP', async () => {
    const { svc, comercial } = await montar();
    await expect(svc.salvar({ codemp: 0 })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.salvar({ codemp: 1.5 })).rejects.toBeInstanceOf(BadRequestException);
    expect(comercial.empresas).not.toHaveBeenCalled();
  });

  it('corpo vazio não muda nada', async () => {
    const { svc, prisma } = await montar({ [ERP.codemp]: '7' });
    await expect(svc.salvar({})).resolves.toEqual({ codemp: 7 });
    expect(prisma.settings.upsert).not.toHaveBeenCalled();
    expect(prisma.settings.deleteMany).not.toHaveBeenCalled();
  });
});
