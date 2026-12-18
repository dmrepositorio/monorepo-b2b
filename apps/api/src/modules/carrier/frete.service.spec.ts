import { BadRequestException } from '@nestjs/common';
import { PERMISSOES_KEY } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { FreteService } from './frete.service';
import { RegrasFreteController } from './regras-frete.controller';

const GO = 4;
const GOIANIA = 258;
const ANAPOLIS = 300;

let proximoId = 1n;
const regra = (r: Record<string, unknown>) => ({
  id: proximoId++,
  coduf: null,
  codcid: null,
  valor_min: 0,
  valor_max: null,
  vlrfrete: 0,
  tipo: null,
  descricao: null,
  prioridade: 0,
  padrao: false,
  ativo: true,
  updated_at: new Date('2026-12-18T00:00:00Z'),
  ...r,
});

function montar(regras: any[]) {
  const prisma = {
    regras_frete: {
      findMany: jest.fn(async ({ where }: any = {}) =>
        regras.filter((r) => (where?.ativo === undefined ? true : r.ativo === where.ativo)),
      ),
      create: jest.fn(async ({ data }: any) => regra(data)),
    },
  };
  const entrega = {
    ufDoParceiro: jest.fn(async () => ({ codcid: GOIANIA, coduf: GO, uf: 'GO' })),
    cidadesDaUf: jest.fn(async () => [
      { codcid: GOIANIA, nome: 'GOIANIA' },
      { codcid: ANAPOLIS, nome: 'ANAPOLIS' },
    ]),
  };
  const erp = {
    transportadoras: jest.fn(async () => [
      { codparc: 10000, nomeparc: 'RETIRAR NA SOCIAL', razaosocial: null, cgc_cpf: null },
      { codparc: 13088, nomeparc: 'SOCIAL EXPRESSO ', razaosocial: null, cgc_cpf: null },
      { codparc: 25739, nomeparc: 'BRASPRESS', razaosocial: null, cgc_cpf: null },
    ]),
  };
  const svc = new FreteService(prisma as any, entrega as any, erp as any);
  return { svc, prisma, entrega, erp };
}

describe('FreteService.opcoes', () => {
  const regras = [
    regra({ codparctransp: 10000, cif_fob: 'R', tipo: 'RETIRA', prioridade: -1 }),
    // Social Expresso em GO: FOB até 999,99; CIF a partir de 1.000.
    regra({ codparctransp: 13088, coduf: GO, cif_fob: 'F', vlrfrete: 45, valor_max: 999.99, descricao: 'Tabela GO', padrao: true }),
    regra({ codparctransp: 13088, coduf: GO, cif_fob: 'C', vlrfrete: 45, valor_min: 1000 }),
    // Em Anápolis a regra da cidade manda.
    regra({ codparctransp: 13088, coduf: GO, codcid: ANAPOLIS, cif_fob: 'F', vlrfrete: 80 }),
    // Braspress só para outra UF.
    regra({ codparctransp: 25739, coduf: 9, cif_fob: 'F', vlrfrete: 10 }),
    // Transportadora inativa no ERP não aparece.
    regra({ codparctransp: 99999, cif_fob: 'F', vlrfrete: 1 }),
    regra({ codparctransp: 25739, cif_fob: 'F', vlrfrete: 5, ativo: false }),
  ];

  it('uma opção por transportadora, com a regra da faixa e o próximo CIF', async () => {
    const { svc } = montar(regras);
    expect(await svc.opcoes(121, 500)).toEqual([
      { codparc: 10000, nome: 'RETIRAR NA SOCIAL', descricao: null, tipo: 'RETIRA', vlrfrete: 0, cif_fob: 'R', minimo_cif: 0, padrao: false },
      { codparc: 13088, nome: 'SOCIAL EXPRESSO', descricao: 'Tabela GO', tipo: null, vlrfrete: 45, cif_fob: 'F', minimo_cif: 1000, padrao: true },
    ]);
  });

  it('acima do mínimo vira CIF, sem cobrar frete do cliente', async () => {
    const { svc } = montar(regras);
    const r = await svc.opcoes(121, 1500);
    expect(r.find((o) => o.codparc === 13088)).toMatchObject({ cif_fob: 'C', vlrfrete: 0, minimo_cif: 0 });
  });

  it('a regra da cidade escolhida vence a da UF', async () => {
    const { svc } = montar(regras);
    const r = await svc.opcoes(121, 1500, ANAPOLIS);
    expect(r.find((o) => o.codparc === 13088)).toMatchObject({ cif_fob: 'F', vlrfrete: 80, minimo_cif: 0 });
  });

  it('cidade de outra UF é recusada', async () => {
    const { svc } = montar(regras);
    await expect(svc.opcoes(121, 100, 5948)).rejects.toThrow('A entrega precisa ser em cidade de GO.');
  });

  it('cliente sem cidade no cadastro e sem cidade escolhida não tem opção', async () => {
    const { svc, entrega, prisma } = montar(regras);
    entrega.ufDoParceiro.mockResolvedValueOnce(null as any);
    expect(await svc.opcoes(121, 100)).toEqual([]);
    expect(prisma.regras_frete.findMany).not.toHaveBeenCalled();
  });
});

describe('FreteService: cadastro de regras', () => {
  it('recusa parceiro que não é transportadora ativa no ERP', async () => {
    const { svc, prisma } = montar([]);
    await expect(svc.criarRegra({ codparctransp: 121, cif_fob: 'F' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.regras_frete.create).not.toHaveBeenCalled();
  });

  it('recusa faixa invertida e cidade sem UF ou de outra UF', async () => {
    const { svc } = montar([]);
    await expect(
      svc.criarRegra({ codparctransp: 13088, cif_fob: 'F', valor_min: 100, valor_max: 50 }),
    ).rejects.toThrow('O valor máximo da faixa é menor que o mínimo.');
    await expect(svc.criarRegra({ codparctransp: 13088, cif_fob: 'F', codcid: GOIANIA })).rejects.toThrow(
      'Informe a UF da cidade.',
    );
    await expect(
      svc.criarRegra({ codparctransp: 13088, cif_fob: 'F', coduf: GO, codcid: 5948 }),
    ).rejects.toThrow('A cidade 5948 não é da UF 4.');
  });

  it('grava a regra com o nome da transportadora do ERP', async () => {
    const { svc, prisma } = montar([]);
    const r = await svc.criarRegra(
      { codparctransp: 13088, cif_fob: 'C', coduf: GO, valor_min: 1000, descricao: ' CIF GO ' },
      7,
    );
    expect(prisma.regras_frete.create.mock.calls[0][0].data).toMatchObject({
      codparctransp: 13088,
      coduf: GO,
      codcid: null,
      valor_min: 1000,
      cif_fob: 'C',
      descricao: 'CIF GO',
      alterado_por: 7n,
    });
    expect(r).toMatchObject({ transportadora: 'SOCIAL EXPRESSO', valor_min: 1000, cif_fob: 'C' });
  });

  it('o cadastro exige a permissão de configurações do painel', () => {
    expect(Reflect.getMetadata(PERMISSOES_KEY, RegrasFreteController)).toEqual([
      PERMISSOES.ADMIN_CONFIG_GERENCIAR,
    ]);
  });
});

describe('FreteService.faixasOffline (GET /sync/frete)', () => {
  it('sem regras: formato antigo vazio, sem consultar o ERP', async () => {
    const { svc, erp, entrega } = montar([]);
    await expect(svc.faixasOffline()).resolves.toEqual({ minimo_nota: 0, itens: [] });
    expect(erp.transportadoras).not.toHaveBeenCalled();
    expect(entrega.cidadesDaUf).not.toHaveBeenCalled();
  });

  it('deriva das regras: UF vira cada cidade, cidade vence UF, padrão escolhe a transportadora', async () => {
    const { svc, entrega } = montar([
      // Geral: não dá para listar todas as cidades, fica de fora.
      regra({ codparctransp: 10000, cif_fob: 'R', prioridade: -1 }),
      // Social Expresso (padrão) em GO: FOB 45 até 999,99; CIF a partir de 1.000.
      regra({ codparctransp: 13088, coduf: GO, cif_fob: 'F', vlrfrete: 45, valor_max: 999.99, padrao: true }),
      regra({ codparctransp: 13088, coduf: GO, cif_fob: 'C', vlrfrete: 45, valor_min: 1000 }),
      // Em Goiânia a Social Expresso tem regra própria: vence a da UF.
      regra({ codparctransp: 13088, coduf: GO, codcid: GOIANIA, cif_fob: 'F', vlrfrete: 20.005, valor_max: 499.99 }),
      regra({ codparctransp: 13088, coduf: GO, codcid: GOIANIA, cif_fob: 'C', valor_min: 500 }),
      // Braspress em Anápolis, mais barata mas não é a padrão: perde.
      regra({ codparctransp: 25739, coduf: GO, codcid: ANAPOLIS, cif_fob: 'F', vlrfrete: 10, prioridade: -5 }),
      // Transportadora inativa no ERP e regra inativa: fora.
      regra({ codparctransp: 99999, coduf: GO, codcid: 999, cif_fob: 'F', vlrfrete: 1 }),
      regra({ codparctransp: 13088, coduf: GO, codcid: 777, cif_fob: 'F', vlrfrete: 1, ativo: false }),
    ]);

    const r = await svc.faixasOffline();

    expect(r).toEqual({
      minimo_nota: 0,
      itens: [
        { codcid: GOIANIA, valor_de: 0, valor_ate: 499.99, frete: 20.01 },
        { codcid: GOIANIA, valor_de: 500, valor_ate: null, frete: 0 },
        { codcid: ANAPOLIS, valor_de: 0, valor_ate: 999.99, frete: 45 },
        { codcid: ANAPOLIS, valor_de: 1000, valor_ate: null, frete: 0 },
      ],
    });
    expect(entrega.cidadesDaUf).toHaveBeenCalledTimes(1);
    expect(entrega.cidadesDaUf).toHaveBeenCalledWith(GO);
  });

  it('sem padrão: vale a menor prioridade, depois o menor código', async () => {
    const { svc } = montar([
      regra({ codparctransp: 25739, coduf: GO, codcid: GOIANIA, cif_fob: 'F', vlrfrete: 30, prioridade: 2 }),
      regra({ codparctransp: 13088, coduf: GO, codcid: GOIANIA, cif_fob: 'F', vlrfrete: 40, prioridade: 1 }),
      regra({ codparctransp: 25739, coduf: GO, codcid: ANAPOLIS, cif_fob: 'S' }),
      regra({ codparctransp: 13088, coduf: GO, codcid: ANAPOLIS, cif_fob: 'F', vlrfrete: 9 }),
    ]);
    const r = await svc.faixasOffline();
    expect(r.itens).toEqual([
      { codcid: GOIANIA, valor_de: 0, valor_ate: null, frete: 40 },
      { codcid: ANAPOLIS, valor_de: 0, valor_ate: null, frete: 9 },
    ]);
  });
});
