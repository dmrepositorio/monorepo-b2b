import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { OrderService } from './order.service';
import { OrderController } from './order.controller';
import { AcessoService } from '../../common/auth/acesso.service';
import type { Sessao } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

/**
 * Testes da integração de pagamento online no módulo de pedidos (B2B-10):
 * - D3: somente empresa com CNPJ pode usar `pagamento_online` em POST /orders;
 * - D4: trava impede `POST /orders/:nunota/confirmar` em pedido com pagamento online;
 * - D4: `POST /orders` com `pagamento_online` ignora `codtipvenda` do corpo e usa o da setting;
 * - D4: `POST /orders` sem `pagamento_online` mantém 100% do comportamento anterior;
 * - D5: meio sem CODTIPVENDA / indisponível devolve 409 'meio de pagamento indisponível';
 * - confirmação interna (`confirmarPagamentoOnline`) confirma no ERP e é idempotente.
 */

const CNPJ_VALIDO = '11222333000181';

function criarSessao(overrides: Partial<Sessao> = {}): Sessao {
  return {
    id: 10,
    sid: '00000000-0000-0000-0000-000000000001',
    nome: 'Empresa Teste LTDA',
    email: 'financeiro@empresateste.com.br',
    perfil: 'empresa',
    codvendSessao: 5,
    codvend: null,
    codparc: 1234,
    codemp: null,
    origemPedido: 'empresa',
    podeAjustarPreco: false,
    documento: CNPJ_VALIDO,
    permissoes: [PERMISSOES.PEDIDOS_CRIAR, PERMISSOES.PEDIDOS_VER],
    ...overrides,
  };
}

function criarDepsOrder() {
  const repo = {
    findTopVigente: jest.fn(async () => ({ dhalter: '01/01/2026' })),
    findUnidadesVenda: jest.fn(async () => [
      { codprod: 100, codvol: 'UN', padrao: true, fator: 1, divide: 'M' },
    ]),
    findDadosItem: jest.fn(async () => ({
      codlocal: 1,
      codvol: 'UN',
      saldo_livre: 50,
      saldo_bloqueado: 0,
      bloqueados: 0,
    })),
    findAgoraDoBanco: jest.fn(async () => '2026-12-02 16:00:00'),
    findTransporteByNunota: jest.fn(async () => ({
      codparctransp: 283,
      redespacho: 283,
      cidade: 10,
      cidade_parceiro: 10,
    })),
    findFretePedido: jest.fn(async () => null),
    findPedidoByNunota: jest.fn(async (nunota: number) => ({
      nunota,
      numnota: 0,
      dtneg: '2026-12-02',
      codparc: 1234,
      nomeparc: 'Empresa Teste LTDA',
      vlrnota: 250.5,
      statusnota: 'A',
      pendente: 'S',
      codtipoper: 1000,
      codemp: 1,
      codvend: 5,
      ad_offline: 'S' as string | null,
      codtipvenda: 102,
      descrtipvenda: 'MP PIX',
    })),
    findItensByNunota: jest.fn(async () => [
      {
        sequencia: 1,
        codprod: 100,
        descrprod: 'Filtro de óleo',
        referencia: 'FO-1',
        qtdneg: 2,
        vlrunit: 125.25,
        vlrtot: 250.5,
        vlrdesc: 0,
        percdesc: 0,
        codvol: 'UN',
        fator: 1,
        precobase: 125.25,
      },
    ]),
    pedidoExigePix: jest.fn(async () => false),
  };

  const sankhya = {
    usuario: 'B2B.SOCIAL',
    invokeCom: jest.fn(async (servico: string) => {
      if (servico === 'CACSP.incluirNota') {
        return { pk: { NUNOTA: { $: '3369001' } } };
      }
      return {};
    }),
    saveRecord: jest.fn(async () => ({})),
    invoke: jest.fn(async () => ({})),
    executarBotao: jest.fn(async () => ({})),
    queryFirst: jest.fn(async () => null),
  };

  const mpOrders = new Map<number, any>();
  const mpPayments: any[] = [];

  const prisma = {
    order_submissions: {
      create: jest.fn(async () => ({})),
      findUnique: jest.fn(async () => null),
      update: jest.fn(async () => ({})),
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    mercadopago_orders: {
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const atual = mpOrders.get(where.nunota);
        const salvo = atual ? { ...atual, ...update } : { ...create, confirmado_erp_em: null };
        mpOrders.set(where.nunota, salvo);
        return salvo;
      }),
      findUnique: jest.fn(async ({ where }: any) => mpOrders.get(where.nunota) ?? null),
    },
    mercadopago_payments: {
      findFirst: jest.fn(async ({ where }: any) =>
        mpPayments.find((p) => p.nunota === where.nunota) ?? null,
      ),
    },
  };

  const settings = {
    codtipvendaMercadoPago: jest.fn(async (metodo: string) => {
      if (metodo === 'pix') return 102;
      if (metodo === 'cartao') return 101;
      return null; // boleto desligado
    }),
  };

  const orderService = new OrderService(
    repo as any,
    sankhya as any,
    prisma as any,
    settings as any,
  );
  const acesso = new AcessoService(sankhya as any);
  const controller = new OrderController(orderService, acesso);

  return { orderService, controller, repo, sankhya, prisma, settings, mpOrders, mpPayments };
}

describe('OrderService / OrderController — pagamento_online e trava de confirmação (B2B-10)', () => {
  it('POST /orders com pagamento_online usa CODTIPVENDA das settings, ignora o enviado no corpo e registra trava', async () => {
    const { controller, sankhya, mpOrders } = criarDepsOrder();
    const sessao = criarSessao();

    const resp = await controller.create(
      {
        uuid: randomUUID(),
        codparc: 9999, // sobrescrito pela sessão
        codvend: 99,   // sobrescrito pela sessão
        codemp: 1,
        codtipvenda: 777, // deve ser IGNORADO
        pagamento_online: 'pix',
        itens: [{ codprod: 100, quantidade: 2 }],
      },
      sessao,
    );

    expect(resp.nunota).toBe(3369001);
    expect(sankhya.invokeCom).toHaveBeenCalledWith(
      'CACSP.incluirNota',
      expect.objectContaining({
        nota: expect.objectContaining({
          cabecalho: expect.objectContaining({
            CODTIPVENDA: { $: '102' },
            CODPARC: { $: '1234' },
          }),
        }),
      }),
    );
    expect(mpOrders.get(3369001)).toMatchObject({
      nunota: 3369001,
      codparc: 1234,
      metodo: 'pix',
      codtipvenda: 102,
      status: 'aguardando_pagamento',
    });
  });

  it('POST /orders com pagamento_online indisponível (sem CODTIPVENDA) responde 409 "meio de pagamento indisponível"', async () => {
    const { controller, sankhya } = criarDepsOrder();

    await expect(
      controller.create(
        {
          uuid: randomUUID(),
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          pagamento_online: 'boleto', // mock retorna null
          itens: [{ codprod: 100, quantidade: 1 }],
        },
        criarSessao(),
      ),
    ).rejects.toThrow(new ConflictException('meio de pagamento indisponível'));

    expect(sankhya.invokeCom).not.toHaveBeenCalled();
  });

  it('POST /orders com pagamento_online por vendedor ou empresa sem CNPJ responde 403 (D3)', async () => {
    const { controller, sankhya } = criarDepsOrder();

    const vendedor = criarSessao({
      perfil: 'vendedor',
      codparc: null,
      codvend: 5,
      origemPedido: 'vendedor',
      podeAjustarPreco: true,
      documento: null,
    });

    await expect(
      controller.create(
        {
          uuid: randomUUID(),
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          pagamento_online: 'pix',
          itens: [{ codprod: 100, quantidade: 1 }],
        },
        vendedor,
      ),
    ).rejects.toThrow(ForbiddenException);

    const empresaSemCnpj = criarSessao({ documento: null });
    await expect(
      controller.create(
        {
          uuid: randomUUID(),
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          pagamento_online: 'pix',
          itens: [{ codprod: 100, quantidade: 1 }],
        },
        empresaSemCnpj,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(sankhya.invokeCom).not.toHaveBeenCalled();
  });

  it('POST /orders sem pagamento_online mantém 100% do comportamento anterior (não grava em mercadopago_orders)', async () => {
    const { controller, sankhya, mpOrders } = criarDepsOrder();

    await controller.create(
      {
        uuid: randomUUID(),
        codparc: 1234,
        codvend: 5,
        codemp: 1,
        codtipvenda: 343,
        itens: [{ codprod: 100, quantidade: 1 }],
      },
      criarSessao(),
    );

    expect(sankhya.invokeCom).toHaveBeenCalledWith(
      'CACSP.incluirNota',
      expect.objectContaining({
        nota: expect.objectContaining({
          cabecalho: expect.objectContaining({
            CODTIPVENDA: { $: '343' },
          }),
        }),
      }),
    );
    expect(mpOrders.size).toBe(0);
  });

  it('D4: POST /orders/:nunota/confirmar recusa pedido criado com pagamento_online e nunca chama CACSP.confirmarNota', async () => {
    const { orderService, sankhya, mpOrders } = criarDepsOrder();
    mpOrders.set(3369001, {
      nunota: 3369001,
      codparc: 1234,
      metodo: 'pix',
      codtipvenda: 102,
      status: 'aguardando_pagamento',
      confirmado_erp_em: null,
    });

    await expect(orderService.confirmar(3369001)).rejects.toThrow(ConflictException);
    expect(sankhya.invokeCom).not.toHaveBeenCalledWith('CACSP.confirmarNota', expect.anything());
  });

  it('D4: confirmar() normal continua funcionando para pedido sem pagamento online', async () => {
    const { orderService, sankhya } = criarDepsOrder();

    await orderService.confirmar(3369001);

    expect(sankhya.invokeCom).toHaveBeenCalledWith(
      'CACSP.confirmarNota',
      expect.objectContaining({
        nota: expect.objectContaining({ NUNOTA: { $: '3369001' } }),
      }),
    );
    expect(sankhya.saveRecord).toHaveBeenCalledWith(
      'CabecalhoNota',
      { AD_OFFLINE: '' },
      { NUNOTA: 3369001 },
    );
  });

  it('confirmarPagamentoOnline confirma rascunho no ERP sem chamar Pix BB e é idempotente se já confirmado', async () => {
    const { orderService, repo, sankhya } = criarDepsOrder();

    const r1 = await orderService.confirmarPagamentoOnline(3369001);
    expect(r1.ja_confirmado).toBe(false);
    expect(sankhya.invokeCom).toHaveBeenCalledWith(
      'CACSP.confirmarNota',
      expect.objectContaining({
        nota: expect.objectContaining({ NUNOTA: { $: '3369001' } }),
      }),
    );
    expect(sankhya.executarBotao).not.toHaveBeenCalled();

    // Segunda chamada com pedido já sem marca AD_OFFLINE = 'S' não chama confirmarNota de novo.
    sankhya.invokeCom.mockClear();
    repo.findPedidoByNunota.mockResolvedValueOnce({
      nunota: 3369001,
      numnota: 12345,
      dtneg: '2026-12-02',
      codparc: 1234,
      nomeparc: 'Empresa Teste LTDA',
      vlrnota: 250.5,
      statusnota: 'L',
      pendente: 'N',
      codtipoper: 1000,
      codemp: 1,
      codvend: 5,
      ad_offline: null,
      codtipvenda: 102,
      descrtipvenda: 'MP PIX',
    });

    const r2 = await orderService.confirmarPagamentoOnline(3369001);
    expect(r2.ja_confirmado).toBe(true);
    expect(sankhya.invokeCom).not.toHaveBeenCalled();
  });

  it('recusa pagamento_online em pedido complemento (nunota_principal)', async () => {
    const { orderService } = criarDepsOrder();

    await expect(
      orderService.create(
        {
          uuid: randomUUID(),
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          nunota_principal: 3369000,
          pagamento_online: 'pix',
          itens: [{ codprod: 100, quantidade: 1 }],
        },
        async () => undefined,
      ),
    ).rejects.toThrow(
      new BadRequestException('Pedido complemento não suporta pagamento online.'),
    );
  });
});
