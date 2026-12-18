import { NotFoundException } from '@nestjs/common';
import { PERMISSOES_KEY } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { CondicoesPagamentoController } from './condicoes-pagamento.controller';
import { NegotiationService } from './negotiation.service';

const ERP = [
  { codtipvenda: 11, descricao: 'À VISTA - 2%', taxajuro: 2, tiptaxa: 'E', tipjuro: 'O' },
  { codtipvenda: 343, descricao: 'VENDA - 28/42', taxajuro: 3, tiptaxa: 'U', tipjuro: 'I' },
  { codtipvenda: 77, descricao: 'BOM DIA 30', taxajuro: 0, tiptaxa: 'U', tipjuro: 'O' },
];

function montar(condicoes: any[] = []) {
  const erp = { negociacoesVigentes: jest.fn(async () => ERP) };
  const prisma = {
    condicoes_pagamento: {
      findMany: jest.fn(async () => condicoes),
      upsert: jest.fn(async ({ create }: any) => {
        condicoes.push({ ...create, created_at: new Date(), updated_at: new Date() });
        return create;
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        const antes = condicoes.length;
        condicoes.splice(0, condicoes.length, ...condicoes.filter((c) => c.codtipvenda !== where.codtipvenda));
        return { count: antes - condicoes.length };
      }),
    },
  };
  const svc = new NegotiationService(erp as any, prisma as any);
  return { svc, erp, prisma, condicoes };
}

describe('NegotiationService.list', () => {
  it('negociações do ERP sem "Bom dia", com juro no preço e sem condição cadastrada', async () => {
    const { svc } = montar();
    expect(await svc.list(9)).toEqual([
      {
        codtipvenda: 11,
        descricao: 'À VISTA - 2%',
        do_vendedor: false,
        pix: false,
        juro_no_preco: 0,
        desconto_maximo: 2,
        valor_maximo: null,
      },
      {
        codtipvenda: 343,
        descricao: 'VENDA - 28/42',
        do_vendedor: false,
        pix: false,
        juro_no_preco: 3,
        desconto_maximo: 3,
        valor_maximo: null,
      },
    ]);
  });

  it('a condição de pagamento do B2B define desconto máximo e teto', async () => {
    const { svc } = montar([
      { codtipvenda: 343, prazo: '28/42 dias', desconto_maximo: '7.5', valor_maximo: '5000', updated_at: new Date() },
    ]);
    const r = await svc.list();
    expect(r.find((n) => n.codtipvenda === 343)).toMatchObject({
      desconto_maximo: 7.5,
      valor_maximo: 5000,
    });
    const mapa = await svc.findAtivasPorCodigo();
    expect(mapa.get(343)).toMatchObject({ prazo: '28/42 dias', taxajuro: 3 });
    // "Bom dia" fica fora da lista, mas continua sendo negociação ativa.
    expect(mapa.has(77)).toBe(true);
  });
});

describe('NegotiationService: cadastro de condições', () => {
  it('grava só negociação ativa no ERP', async () => {
    const { svc, prisma } = montar();
    await expect(svc.salvarCondicao(999, { prazo: 'x' })).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.condicoes_pagamento.upsert).not.toHaveBeenCalled();

    const r = await svc.salvarCondicao(343, { prazo: ' 28/42 dias ', desconto_maximo: 5 }, 10);
    expect(prisma.condicoes_pagamento.upsert.mock.calls[0][0].create).toMatchObject({
      codtipvenda: 343,
      prazo: '28/42 dias',
      desconto_maximo: 5,
      valor_maximo: null,
      alterado_por: 10n,
    });
    expect(r).toMatchObject({ codtipvenda: 343, descricao: 'VENDA - 28/42', ativa_no_erp: true, prazo: '28/42 dias' });
  });

  it('remover inexistente responde 404', async () => {
    const { svc } = montar([{ codtipvenda: 11, updated_at: new Date() }]);
    await expect(svc.removerCondicao(343)).rejects.toBeInstanceOf(NotFoundException);
    expect(await svc.removerCondicao(11)).toEqual({ removida: true, codtipvenda: 11 });
  });

  it('o cadastro exige a permissão de configurações do painel', () => {
    expect(Reflect.getMetadata(PERMISSOES_KEY, CondicoesPagamentoController)).toEqual([
      PERMISSOES.ADMIN_CONFIG_GERENCIAR,
    ]);
  });
});
