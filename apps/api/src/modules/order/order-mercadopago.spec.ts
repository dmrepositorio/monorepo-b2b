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
import { SettingsService } from '../settings/settings.service';
import { MERCADOPAGO_CHAVES } from '../settings/settings.catalog';

/**
 * Testes da integração de pagamento online no módulo de pedidos (B2B-10 — Rodada 3):
 * - D3: somente empresa com CNPJ pode usar `pagamento_online` em POST /orders;
 * - D4: trava impede `POST /orders/:nunota/confirmar` em pedido com pagamento online;
 * - D4: `POST /orders` com `pagamento_online` ignora `codtipvenda` do corpo e usa o da setting;
 * - D4: `POST /orders` sem `pagamento_online` mantém comportamento anterior;
 * - D5: meio sem CODTIPVENDA / indisponível devolve 409 'meio de pagamento indisponível';
 * - T1/T2/T4/T5: chave desligada, modo produção bloqueado, empresa de teste (22740455000186),
 *   pedido de teste com nunota negativo da sequence, preço só-leitura e ZERO escritas no ERP;
 * - F1: edição/remoção de item e descarte travados (409) enquanto pagamento pendente/ativo;
 * - F4: bloqueia contorno do D4 com CODTIPVENDA do MP em POST /orders (sem pagamento_online)
 *   e POST /orders/:n/confirmar, com a chave ligada ou desligada;
 * - F6: `confirmarPagamentoOnline` lê STATUSNOTA/AD_OFFLINE e nunca chama confirmarNota 2x.
 */

const CNPJ_TESTE = '22740455000186';
const CNPJ_OUTRA_EMPRESA = '11222333000181';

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
    documento: CNPJ_TESTE,
    permissoes: [PERMISSOES.PEDIDOS_CRIAR, PERMISSOES.PEDIDOS_VER],
    ...overrides,
  };
}

function criarDepsOrder(opcoes?: {
  settingsIniciais?: Record<string, string>;
  liberarProducaoMock?: boolean;
}) {
  const settingsMap = new Map<string, string>(
    Object.entries(
      opcoes?.settingsIniciais ?? {
        [MERCADOPAGO_CHAVES.ativo]: 'S',
        [MERCADOPAGO_CHAVES.modo]: 'producao',
        [MERCADOPAGO_CHAVES.access_token]: 'prod-token-mock',
        [MERCADOPAGO_CHAVES.public_key]: 'prod-pub-mock',
        [MERCADOPAGO_CHAVES.webhook_secret]: 'prod-whsec-mock',
        [MERCADOPAGO_CHAVES.codtipvenda_cartao]: '101',
        [MERCADOPAGO_CHAVES.codtipvenda_pix]: '102',
      },
    ),
  );

  const repo = {
    findTopVigente: jest.fn(async () => ({ dhalter: '01/01/2026' })),
    findUnidadesVenda: jest.fn(async () => [
      { codprod: 100, codvol: 'UN', padrao: true, fator: 1, multipvlr: 1, divide: 'M' },
      { codprod: 100, codvol: 'CX', padrao: false, fator: 10, multipvlr: 1, divide: 'M' },
    ]),
    findCodtabDoCliente: jest.fn(async () => 1),
    findPrecosPromocao: jest.fn(async () => [
      { codprod: 100, preco: 125.25, preco_promo: null },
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
      dtfatur: null as string | null,
      codtipvenda: 343,
      descrtipvenda: '30 DIAS',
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
    findItemNota: jest.fn(async () => ({
      sequencia: 1,
      codprod: 100,
      codvol: 'UN',
      fator: 1,
      qtdneg: 2,
      vlrunit: 125.25,
      percdesc: 0,
      precobase: 125.25,
    })),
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
    queryFirst: jest.fn(async () => ({ codvend: 5, codparc: 1234, da_carteira: 1 })),
  };

  const mpOrders = new Map<number, any>();
  const mpTestOrders = new Map<number, any>();
  const mpPayments: any[] = [];
  const orderSubmissions = new Map<string, { uuid: string; nunota: number | null; revisao: number }>();
  let seqTeste = 0;

  const prisma = {
    $queryRawUnsafe: jest.fn(async (sql: string) => {
      if (sql.includes('mercadopago_teste_nunota_seq')) {
        seqTeste += 1;
        return [{ nextval: BigInt(seqTeste) }];
      }
      return [];
    }),
    settings: {
      findMany: jest.fn(async (args?: any) => {
        const filtro = args?.where?.chave?.in as string[] | undefined;
        const todas = [...settingsMap.entries()].map(([chave, valor]) => ({
          chave,
          valor,
          object_key: null,
          mime: null,
          updated_at: new Date(),
        }));
        return filtro ? todas.filter((l) => filtro.includes(l.chave)) : todas;
      }),
    },
    order_submissions: {
      create: jest.fn(async ({ data }: any) => {
        if (orderSubmissions.has(data.uuid)) {
          throw new Error('Unique constraint failed on uuid');
        }
        const row = { uuid: data.uuid, nunota: null, revisao: 0 };
        orderSubmissions.set(data.uuid, row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: any) => orderSubmissions.get(where.uuid) ?? null),
      update: jest.fn(async ({ where, data }: any) => {
        const atual = orderSubmissions.get(where.uuid);
        const atualizado = {
          uuid: where.uuid,
          nunota: data.nunota ?? atual?.nunota ?? null,
          revisao: data.revisao ?? atual?.revisao ?? 0,
        };
        orderSubmissions.set(where.uuid, atualizado);
        return atualizado;
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        let count = 0;
        for (const [k, v] of orderSubmissions.entries()) {
          if (
            (where.uuid !== undefined && k === where.uuid && (where.nunota === undefined || v.nunota === where.nunota)) ||
            (where.uuid === undefined && where.nunota !== undefined && v.nunota === where.nunota)
          ) {
            orderSubmissions.delete(k);
            count += 1;
          }
        }
        return { count };
      }),
    },
    mercadopago_orders: {
      create: jest.fn(async ({ data }: any) => {
        const salvo = {
          mp_payment_id_aprovado: null,
          confirmado_erp_em: null,
          ultimo_erro_erp: null,
          created_at: new Date(),
          updated_at: new Date(),
          ...data,
        };
        mpOrders.set(data.nunota, salvo);
        return salvo;
      }),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const atual = mpOrders.get(where.nunota);
        const salvo = atual
          ? { ...atual, ...update }
          : {
              ...create,
              mp_payment_id_aprovado: null,
              confirmado_erp_em: null,
              ultimo_erro_erp: null,
            };
        mpOrders.set(where.nunota, salvo);
        return salvo;
      }),
      findUnique: jest.fn(async ({ where }: any) => mpOrders.get(where.nunota) ?? null),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const atual = mpOrders.get(where.nunota);
        if (!atual) return { count: 0 };
        if (where.status !== undefined && atual.status !== where.status) return { count: 0 };
        if (where.confirmado_erp_em === null && atual.confirmado_erp_em !== null) return { count: 0 };
        if (where.mp_payment_id_aprovado === null && atual.mp_payment_id_aprovado !== null) {
          return { count: 0 };
        }
        mpOrders.set(where.nunota, { ...atual, ...data });
        return { count: 1 };
      }),
    },
    mercadopago_test_orders: {
      create: jest.fn(async ({ data }: any) => {
        const salvo = {
          created_at: new Date(),
          updated_at: new Date(),
          ...data,
        };
        mpTestOrders.set(data.nunota, salvo);
        return salvo;
      }),
      findUnique: jest.fn(async ({ where }: any) => mpTestOrders.get(where.nunota) ?? null),
    },
    mercadopago_payments: {
      findFirst: jest.fn(async ({ where }: any) => {
        return (
          mpPayments.find((p) => {
            if (where.nunota !== undefined && p.nunota !== where.nunota) return false;
            if (where.status?.in && !where.status.in.includes(p.status)) return false;
            return true;
          }) ?? null
        );
      }),
    },
  };

  const settings = new SettingsService(
    prisma as any,
    {} as any,
    { findAtivasPorCodigo: jest.fn(async () => new Map()) } as any,
  );
  if (opcoes?.liberarProducaoMock) {
    jest.spyOn(settings, 'modoProducaoLiberado').mockReturnValue(true);
  }

  const orderService = new OrderService(
    repo as any,
    sankhya as any,
    prisma as any,
    settings,
  );
  const acesso = new AcessoService(sankhya as any, prisma as any);
  const controller = new OrderController(orderService, acesso);

  return {
    orderService,
    controller,
    repo,
    sankhya,
    prisma,
    settings,
    settingsMap,
    mpOrders,
    mpTestOrders,
    mpPayments,
    orderSubmissions,
  };
}

describe('OrderService / OrderController — pagamento_online, modo teste e travas F1/F4/F6 (B2B-10)', () => {
  it('R3/D4: POST /orders com pagamento_online em produção (mock) usa CODTIPVENDA das settings, ignora o do corpo e registra trava', async () => {
    const { controller, sankhya, mpOrders } = criarDepsOrder({
      liberarProducaoMock: true,
    });
    const sessao = criarSessao();

    const resp = await controller.create(
      {
        uuid: randomUUID(),
        codparc: 9999, // sobrescrito pela sessão
        codvend: 99, // sobrescrito pela sessão
        codemp: 1,
        codtipvenda: 777, // deve ser IGNORADO
        pagamento_online: 'pix',
        itens: [{ codprod: 100, quantidade: 2 }],
      },
      sessao,
    );

    expect(resp.nunota).toBe(3369001);
    expect((resp as any).teste).toBe(false);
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

  it('T1: chave mercadopago_ativo desligada -> POST /orders com pagamento_online responde 409 "meio de pagamento indisponível"', async () => {
    const { controller, sankhya } = criarDepsOrder({
      settingsIniciais: {
        // mercadopago_ativo ausente = desligada
        [MERCADOPAGO_CHAVES.modo]: 'teste',
        [MERCADOPAGO_CHAVES.cnpj_teste]: CNPJ_TESTE,
        [MERCADOPAGO_CHAVES.teste_access_token]: 'TEST-token',
        [MERCADOPAGO_CHAVES.teste_public_key]: 'TEST-pub',
        [MERCADOPAGO_CHAVES.teste_webhook_secret]: 'TEST-wh',
      },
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
        criarSessao(),
      ),
    ).rejects.toThrow(new ConflictException('meio de pagamento indisponível'));

    expect(sankhya.invokeCom).not.toHaveBeenCalled();
  });

  it('T2: em runtime real, modo="producao" bloqueia POST /orders com pagamento_online (409 "meio de pagamento indisponível")', async () => {
    // Sem liberarProducaoMock: runtime real!
    const { controller, sankhya } = criarDepsOrder();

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
        criarSessao(),
      ),
    ).rejects.toThrow(new ConflictException('meio de pagamento indisponível'));

    expect(sankhya.invokeCom).not.toHaveBeenCalled();
  });

  it('T4/T5: empresa de teste cria pedido de teste com nunota negativo da SEQUENCE, preço só-leitura e ZERO escrita no ERP', async () => {
    const { controller, repo, sankhya, mpOrders, mpTestOrders } = criarDepsOrder({
      settingsIniciais: {
        [MERCADOPAGO_CHAVES.ativo]: 'S',
        [MERCADOPAGO_CHAVES.modo]: 'teste',
        [MERCADOPAGO_CHAVES.cnpj_teste]: CNPJ_TESTE,
        [MERCADOPAGO_CHAVES.teste_access_token]: 'TEST-token-1234',
        [MERCADOPAGO_CHAVES.teste_public_key]: 'TEST-pub-1234',
        [MERCADOPAGO_CHAVES.teste_webhook_secret]: 'TEST-wh-1234',
        // Sem CODTIPVENDA (T6)
      },
    });

    const resp = await controller.create(
      {
        uuid: randomUUID(),
        codparc: 1234,
        codvend: 5,
        codemp: 1,
        pagamento_online: 'pix',
        itens: [{ codprod: 100, quantidade: 2 }],
      },
      criarSessao({ documento: CNPJ_TESTE, codparc: 1234 }),
    );

    expect(resp.nunota).toBe(-1);
    expect((resp as any).teste).toBe(true);
    expect(resp.valor).toBe(250.5);
    expect(mpOrders.get(-1)).toMatchObject({
      nunota: -1,
      codparc: 1234,
      metodo: 'pix',
      status: 'aguardando_pagamento',
    });
    expect(mpTestOrders.get(-1)).toMatchObject({
      nunota: -1,
      codparc: 1234,
      valor: 250.5,
    });

    // Leitura do ERP para preço/unidades é permitida; ESCRITA é estritamente ZERO!
    expect(repo.findCodtabDoCliente).toHaveBeenCalledWith(1234);
    expect(repo.findPrecosPromocao).toHaveBeenCalledTimes(1);
    expect(sankhya.invokeCom).not.toHaveBeenCalled();
    expect(sankhya.saveRecord).not.toHaveBeenCalled();
    expect(sankhya.invoke).not.toHaveBeenCalled();
    expect(sankhya.executarBotao).not.toHaveBeenCalled();

    // T5: dono consegue consultar o pedido negativo; outra empresa recebe 403 sem consultar ERP!
    sankhya.queryFirst.mockClear();
    const detalhe = await controller.findOne(
      -1,
      criarSessao({ documento: CNPJ_TESTE, codparc: 1234 }),
    );
    expect(detalhe.nunota).toBe(-1);
    expect((detalhe as any).teste).toBe(true);
    expect(sankhya.queryFirst).not.toHaveBeenCalled();

    await expect(
      controller.findOne(
        -1,
        criarSessao({ documento: CNPJ_OUTRA_EMPRESA, codparc: 9999 }),
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(sankhya.queryFirst).not.toHaveBeenCalled();
  });

  it('T4: empresa diferente do cnpj_teste ou cnpj_teste vazio recebe 409 "meio de pagamento indisponível"', async () => {
    const { controller, sankhya, settingsMap } = criarDepsOrder({
      settingsIniciais: {
        [MERCADOPAGO_CHAVES.ativo]: 'S',
        [MERCADOPAGO_CHAVES.modo]: 'teste',
        [MERCADOPAGO_CHAVES.cnpj_teste]: CNPJ_TESTE,
        [MERCADOPAGO_CHAVES.teste_access_token]: 'TEST-token-1234',
        [MERCADOPAGO_CHAVES.teste_public_key]: 'TEST-pub-1234',
        [MERCADOPAGO_CHAVES.teste_webhook_secret]: 'TEST-wh-1234',
      },
    });

    await expect(
      controller.create(
        {
          uuid: randomUUID(),
          codparc: 9999,
          codvend: 5,
          codemp: 1,
          pagamento_online: 'pix',
          itens: [{ codprod: 100, quantidade: 1 }],
        },
        criarSessao({ documento: CNPJ_OUTRA_EMPRESA, codparc: 9999 }),
      ),
    ).rejects.toThrow(new ConflictException('meio de pagamento indisponível'));

    // cnpj_teste vazio -> ninguém vê, nem a empresa de teste.
    settingsMap.delete(MERCADOPAGO_CHAVES.cnpj_teste);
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
        criarSessao({ documento: CNPJ_TESTE, codparc: 1234 }),
      ),
    ).rejects.toThrow(new ConflictException('meio de pagamento indisponível'));

    expect(sankhya.invokeCom).not.toHaveBeenCalled();
  });

  it('POST /orders com pagamento_online indisponível (sem CODTIPVENDA em produção) responde 409 "meio de pagamento indisponível"', async () => {
    const { controller, sankhya } = criarDepsOrder({ liberarProducaoMock: true });

    await expect(
      controller.create(
        {
          uuid: randomUUID(),
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          pagamento_online: 'boleto', // sem CODTIPVENDA de boleto
          itens: [{ codprod: 100, quantidade: 1 }],
        },
        criarSessao(),
      ),
    ).rejects.toThrow(new ConflictException('meio de pagamento indisponível'));

    expect(sankhya.invokeCom).not.toHaveBeenCalled();
  });

  it('POST /orders com pagamento_online por vendedor ou empresa sem CNPJ responde 403 (D3)', async () => {
    const { controller, sankhya } = criarDepsOrder({ liberarProducaoMock: true });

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

  it('POST /orders sem pagamento_online mantém comportamento anterior para CODTIPVENDA comum (não grava em mercadopago_orders)', async () => {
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

  it('F1: PATCH /orders/:n/itens, DELETE itens e DELETE /orders/:n respondem 409 enquanto houver pagamento pendente ou mercadopago_orders em andamento', async () => {
    const { orderService, sankhya, mpOrders, mpPayments } = criarDepsOrder();

    // Caso 1: pagamento Pix pendente (cliente pagou R$100 e tenta subir o total do rascunho)
    mpPayments.push({ id: 1n, nunota: 3369001, status: 'pending' });

    await expect(
      orderService.alterarQuantidade(3369001, { sequencia: 1, quantidade: 50 }),
    ).rejects.toThrow(ConflictException);
    await expect(orderService.removerItem(3369001, 1)).rejects.toThrow(
      ConflictException,
    );
    await expect(orderService.descartar(3369001)).rejects.toThrow(
      ConflictException,
    );

    // Caso 2: sem pagamento pendente, mas mercadopago_orders em aguardando_pagamento / erro_confirmacao_erp
    mpPayments.length = 0;
    for (const status of [
      'aguardando_pagamento',
      'confirmando_erp',
      'erro_confirmacao_erp',
    ]) {
      mpOrders.set(3369002, {
        nunota: 3369002,
        codparc: 1234,
        metodo: 'pix',
        codtipvenda: 102,
        status,
        confirmado_erp_em: null,
        mp_payment_id_aprovado: null,
      });

      await expect(
        orderService.alterarQuantidade(3369002, { sequencia: 1, quantidade: 10 }),
      ).rejects.toThrow(ConflictException);
      await expect(orderService.removerItem(3369002, 1)).rejects.toThrow(
        ConflictException,
      );
      await expect(orderService.descartar(3369002)).rejects.toThrow(
        ConflictException,
      );
    }

    expect(sankhya.invokeCom).not.toHaveBeenCalled();
    expect(sankhya.invoke).not.toHaveBeenCalled();
  });

  it('F4: bloqueia POST /orders SEM pagamento_online e POST /orders/:n/confirmar com CODTIPVENDA do MP (chave ligada OU desligada)', async () => {
    // 1) Chave LIGADA
    const ligado = criarDepsOrder({
      settingsIniciais: {
        [MERCADOPAGO_CHAVES.ativo]: 'S',
        [MERCADOPAGO_CHAVES.codtipvenda_pix]: '102',
      },
    });
    await expect(
      ligado.controller.create(
        {
          uuid: randomUUID(),
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          codtipvenda: 102, // CODTIPVENDA do MP sem pagamento_online!
          itens: [{ codprod: 100, quantidade: 1 }],
        },
        criarSessao(),
      ),
    ).rejects.toThrow(ConflictException);
    expect(ligado.sankhya.invokeCom).not.toHaveBeenCalled();

    // 2) Chave DESLIGADA: trava continua valendo!
    const desligado = criarDepsOrder({
      settingsIniciais: {
        // mercadopago_ativo ausente (desligada!)
        [MERCADOPAGO_CHAVES.codtipvenda_cartao]: '101',
        [MERCADOPAGO_CHAVES.codtipvenda_pix]: '102',
      },
    });
    await expect(
      desligado.controller.create(
        {
          uuid: randomUUID(),
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          codtipvenda: 101,
          itens: [{ codprod: 100, quantidade: 1 }],
        },
        criarSessao(),
      ),
    ).rejects.toThrow(ConflictException);
    expect(desligado.sankhya.invokeCom).not.toHaveBeenCalled();

    // 3) POST /orders/:n/confirmar em pedido sem linha em mercadopago_orders,
    // mas gravado no ERP com CODTIPVENDA do MP -> 409 com chave desligada!
    desligado.repo.findPedidoByNunota.mockResolvedValueOnce({
      nunota: 3369050,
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
      ad_offline: 'S',
      dtfatur: null,
      codtipvenda: 102, // CODTIPVENDA do MP!
      descrtipvenda: 'MP PIX',
    });

    await expect(desligado.orderService.confirmar(3369050)).rejects.toThrow(
      ConflictException,
    );
    expect(desligado.sankhya.invokeCom).not.toHaveBeenCalledWith(
      'CACSP.confirmarNota',
      expect.anything(),
    );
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
    expect(sankhya.invokeCom).not.toHaveBeenCalledWith(
      'CACSP.confirmarNota',
      expect.anything(),
    );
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

  it('F6: confirmarPagamentoOnline NÃO chama confirmarNota em nota já confirmada (STATUSNOTA=L) quando apenas AD_OFFLINE ficou pendente', async () => {
    const { orderService, repo, sankhya } = criarDepsOrder();

    // Simula cenário em que confirmarNota já rodou (statusnota='L') mas o
    // saveRecord do AD_OFFLINE falhou (ad_offline ainda 'S').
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
      ad_offline: 'S',
      dtfatur: null,
      codtipvenda: 102,
      descrtipvenda: 'MP PIX',
    });

    const res = await orderService.confirmarPagamentoOnline(3369001);
    expect(res.ja_confirmado).toBe(true);
    expect(sankhya.invokeCom).not.toHaveBeenCalledWith(
      'CACSP.confirmarNota',
      expect.anything(),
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
    sankhya.saveRecord.mockClear();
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
      dtfatur: null,
      codtipvenda: 102,
      descrtipvenda: 'MP PIX',
    });

    const r2 = await orderService.confirmarPagamentoOnline(3369001);
    expect(r2.ja_confirmado).toBe(true);
    expect(sankhya.invokeCom).not.toHaveBeenCalled();
    expect(sankhya.saveRecord).not.toHaveBeenCalled();
  });

  it('recusa pagamento_online em pedido complemento (nunota_principal)', async () => {
    const { orderService } = criarDepsOrder({ liberarProducaoMock: true });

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
        criarSessao(),
      ),
    ).rejects.toThrow(
      new BadRequestException('Pedido complemento não suporta pagamento online.'),
    );
  });

  describe('B2B-31 — revisão no refazer de rascunho online, migração para tradicional e idempotência', () => {
    it('reenvio com mesma revisão devolve duplicado: true + revisao atual sem criar novo pedido', async () => {
      const { controller, sankhya } = criarDepsOrder({ liberarProducaoMock: true });
      const sessao = criarSessao();
      const uuid = randomUUID();

      const r1 = await controller.create(
        {
          uuid,
          revisao: 1,
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          pagamento_online: 'pix',
          itens: [{ codprod: 100, quantidade: 2 }],
        },
        sessao,
      );
      expect(r1.duplicado).toBe(false);
      expect((r1 as any).revisao).toBe(1);

      const r2 = await controller.create(
        {
          uuid,
          revisao: 1,
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          pagamento_online: 'pix',
          itens: [{ codprod: 100, quantidade: 2 }],
        },
        sessao,
      );
      expect(r2.duplicado).toBe(true);
      expect(r2.nunota).toBe(r1.nunota);
      expect((r2 as any).revisao).toBe(1);
      expect(
        sankhya.invokeCom.mock.calls.filter(([svc]) => svc === 'CACSP.incluirNota'),
      ).toHaveLength(1);
    });

    it('permite refazer rascunho online sem pagamento ativo (aguardando_pagamento) para outro online ou tradicional e confirmar sem 409', async () => {
      const { controller, orderService, sankhya, mpOrders } = criarDepsOrder({
        liberarProducaoMock: true,
      });
      let seqNunota = 3369100;
      sankhya.invokeCom.mockImplementation(async (servico: string) => {
        if (servico === 'CACSP.incluirNota') {
          seqNunota += 1;
          return { pk: { NUNOTA: { $: String(seqNunota) } } };
        }
        return {};
      });

      const sessao = criarSessao();
      const uuid = randomUUID();

      // 1) Rascunho online rev=1 (POST /payments falha antes de gravar: sem linha em mercadopago_payments)
      const r1 = await controller.create(
        {
          uuid,
          revisao: 1,
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          pagamento_online: 'pix',
          itens: [{ codprod: 100, quantidade: 2 }],
        },
        sessao,
      );
      expect(r1.nunota).toBe(3369101);
      expect(mpOrders.get(3369101).status).toBe('aguardando_pagamento');

      // 2) Refaz online com rev=2 -> cancela 3369101 e cria 3369102
      const r2 = await controller.create(
        {
          uuid,
          revisao: 2,
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          pagamento_online: 'pix',
          itens: [{ codprod: 100, quantidade: 2 }],
        },
        sessao,
      );
      expect(r2.duplicado).toBe(false);
      expect(r2.nunota).toBe(3369102);
      expect((r2 as any).revisao).toBe(2);
      expect(mpOrders.get(3369101).status).toBe('cancelado');
      expect(mpOrders.get(3369102).status).toBe('aguardando_pagamento');

      // 3) Refaz para fluxo tradicional (codtipvenda 343) com rev=3 -> cancela 3369102, cria 3369103 tradicional e confirma sem 409!
      const r3 = await controller.create(
        {
          uuid,
          revisao: 3,
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          codtipvenda: 343,
          itens: [{ codprod: 100, quantidade: 2 }],
        },
        sessao,
      );
      expect(r3.duplicado).toBe(false);
      expect(r3.nunota).toBe(3369103);
      expect((r3 as any).revisao).toBe(3);
      expect(mpOrders.get(3369102).status).toBe('cancelado');
      expect(mpOrders.has(3369103)).toBe(false);

      // Confirmar o novo pedido tradicional NÃO devolve 409!
      await expect(orderService.confirmar(3369103)).resolves.toBeDefined();
    });

    it('continua bloqueando (409) refazer de rascunho online que já possui pagamento pendente ou aprovado', async () => {
      const { controller, mpPayments } = criarDepsOrder({ liberarProducaoMock: true });
      const sessao = criarSessao();
      const uuid = randomUUID();

      const r1 = await controller.create(
        {
          uuid,
          revisao: 1,
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          pagamento_online: 'pix',
          itens: [{ codprod: 100, quantidade: 2 }],
        },
        sessao,
      );

      mpPayments.push({ id: 1n, nunota: r1.nunota, status: 'pending' });

      await expect(
        controller.create(
          {
            uuid,
            revisao: 2,
            codparc: 1234,
            codvend: 5,
            codemp: 1,
            codtipvenda: 343,
            itens: [{ codprod: 100, quantidade: 2 }],
          },
          sessao,
        ),
      ).rejects.toThrow(ConflictException);
    });
  });
});
