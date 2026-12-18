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
import { PedidoErpService } from './pedido-erp.service';
import {
  criarTabelaEnvios,
  fakeClientesErp,
  fakeEntrega,
  FakePedidoErp,
} from './testing/fake-pedido-erp';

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
 * - F6: `confirmarPagamentoOnline` não chama o ERP: marca enviado_em e diz se já estava
 *   encerrado (enviado_em, STATUSNOTA != A ou DTFATUR).
 *
 * Pedido pela API Gateway (#14): o ERP é o FakePedidoErp; "escrita no ERP" = incluir/alterar.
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

  const erp = new FakePedidoErp();
  erp.proximoNunota = 3369000;
  erp.produto(100, {
    codvol: 'UN',
    preco: 125.25,
    descrprod: 'Filtro de óleo',
    alternativas: [{ codvol: 'CX', fator: 10 }],
  });
  const envios = criarTabelaEnvios();
  const clientesErp = fakeClientesErp({ erp, carteira: new Map([[1234, 5]]) });

  /** Rascunho já gravado no ERP pelo B2B (editável). */
  const semearRascunho = (nunota: number, extra: Record<string, unknown> = {}) => {
    erp.semear(
      { nunota, codparc: 1234, codvend: 5, codtipvenda: 343, ...extra },
      [{ codprod: 100, qtdneg: 2, vlrunit: 125.25, codvol: 'UN' }],
    );
    envios.semear({ uuid: `uuid-${nunota}`, nunota, revisao: 1, codparc: 1234, codvend: 5 });
  };

  // Caminho antigo da posse (SQL): não pode ser usado com a API Gateway.
  const sankhya = {
    usuario: 'B2B.SOCIAL',
    queryFirst: jest.fn(async () => null),
  };

  const mpOrders = new Map<number, any>();
  const mpTestOrders = new Map<number, any>();
  const mpPayments: any[] = [];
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
    order_submissions: envios,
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
    erp as unknown as PedidoErpService,
    fakeEntrega() as any,
    prisma as any,
    settings,
  );
  const acesso = new AcessoService(sankhya as any, prisma as any, clientesErp as any);
  const controller = new OrderController(orderService, acesso);

  return {
    orderService,
    controller,
    erp,
    envios,
    semearRascunho,
    clientesErp,
    sankhya,
    prisma,
    settings,
    settingsMap,
    mpOrders,
    mpTestOrders,
    mpPayments,
  };
}

describe('OrderService / OrderController — pagamento_online, modo teste e travas F1/F4/F6 (B2B-10)', () => {
  const pedidoOnline = (extra: Record<string, unknown> = {}) => ({
    uuid: randomUUID(),
    codparc: 1234,
    codvend: 5,
    codemp: 1,
    pagamento_online: 'pix' as const,
    itens: [{ codprod: 100, quantidade: 1 }],
    ...extra,
  });

  it('R3/D4: POST /orders com pagamento_online em produção (mock) usa CODTIPVENDA das settings, ignora o do corpo e registra trava', async () => {
    const { controller, erp, mpOrders, envios } = criarDepsOrder({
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
    expect(erp.chamadas.incluir).toHaveLength(1);
    expect(erp.chamadas.incluir[0]).toMatchObject({ codtipvenda: 102, codparc: 1234, codvend: 5 });
    // Preço e simulação também na negociação do Mercado Pago.
    expect(erp.chamadas.precos[0].ctx).toMatchObject({ codtipvenda: 102, codparc: 1234 });
    expect(mpOrders.get(3369001)).toMatchObject({
      nunota: 3369001,
      codparc: 1234,
      metodo: 'pix',
      codtipvenda: 102,
      status: 'aguardando_pagamento',
    });
    // Origem e marca do B2B (antes AD_ORIGEM) ficam em order_submissions e na observação.
    expect(envios.porNunota(3369001)).toMatchObject({ origem: 'empresa', codparc: 1234, enviado_em: null });
    expect(erp.chamadas.incluir[0].observacao).toMatch(/^\[B2B [0-9a-f]{12} cliente\]$/);
  });

  it('T1: chave mercadopago_ativo desligada -> POST /orders com pagamento_online responde 409 "meio de pagamento indisponível"', async () => {
    const { controller, erp } = criarDepsOrder({
      settingsIniciais: {
        // mercadopago_ativo ausente = desligada
        [MERCADOPAGO_CHAVES.modo]: 'teste',
        [MERCADOPAGO_CHAVES.cnpj_teste]: CNPJ_TESTE,
        [MERCADOPAGO_CHAVES.teste_access_token]: 'TEST-token',
        [MERCADOPAGO_CHAVES.teste_public_key]: 'TEST-pub',
        [MERCADOPAGO_CHAVES.teste_webhook_secret]: 'TEST-wh',
      },
    });

    await expect(controller.create(pedidoOnline(), criarSessao())).rejects.toThrow(
      new ConflictException('meio de pagamento indisponível'),
    );

    expect(erp.escritas).toBe(0);
  });

  it('T2: em runtime real, modo="producao" bloqueia POST /orders com pagamento_online (409 "meio de pagamento indisponível")', async () => {
    // Sem liberarProducaoMock: runtime real!
    const { controller, erp } = criarDepsOrder();

    await expect(controller.create(pedidoOnline(), criarSessao())).rejects.toThrow(
      new ConflictException('meio de pagamento indisponível'),
    );

    expect(erp.escritas).toBe(0);
  });

  it('T4/T5: empresa de teste cria pedido de teste com nunota negativo da SEQUENCE, preço só-leitura e ZERO escrita no ERP', async () => {
    const { controller, erp, sankhya, clientesErp, mpOrders, mpTestOrders } = criarDepsOrder({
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
      pedidoOnline({ itens: [{ codprod: 100, quantidade: 2 }] }),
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

    // Leitura do preço no ERP é permitida (erp.precos); ESCRITA é estritamente ZERO!
    expect(erp.chamadas.precos).toHaveLength(1);
    expect(erp.chamadas.precos[0].ctx).toMatchObject({ codparc: 1234, codemp: 1 });
    expect(erp.chamadas.simular).toHaveLength(0);
    expect(erp.escritas).toBe(0);
    expect(erp.pedidos.size).toBe(0);

    // T5: dono consegue consultar o pedido negativo; outra empresa recebe 403 sem consultar ERP!
    const detalhe = await controller.findOne(
      -1,
      criarSessao({ documento: CNPJ_TESTE, codparc: 1234 }),
    );
    expect(detalhe.nunota).toBe(-1);
    expect((detalhe as any).teste).toBe(true);

    await expect(
      controller.findOne(
        -1,
        criarSessao({ documento: CNPJ_OUTRA_EMPRESA, codparc: 9999 }),
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(clientesErp.chamadas.pedido).toHaveLength(0);
    expect(sankhya.queryFirst).not.toHaveBeenCalled();
  });

  it('T4: empresa diferente do cnpj_teste ou cnpj_teste vazio recebe 409 "meio de pagamento indisponível"', async () => {
    const { controller, erp, settingsMap } = criarDepsOrder({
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
        pedidoOnline({ codparc: 9999 }),
        criarSessao({ documento: CNPJ_OUTRA_EMPRESA, codparc: 9999 }),
      ),
    ).rejects.toThrow(new ConflictException('meio de pagamento indisponível'));

    // cnpj_teste vazio -> ninguém vê, nem a empresa de teste.
    settingsMap.delete(MERCADOPAGO_CHAVES.cnpj_teste);
    await expect(
      controller.create(pedidoOnline(), criarSessao({ documento: CNPJ_TESTE, codparc: 1234 })),
    ).rejects.toThrow(new ConflictException('meio de pagamento indisponível'));

    expect(erp.escritas).toBe(0);
    expect(erp.chamadas.precos).toHaveLength(0);
  });

  it('POST /orders com pagamento_online indisponível (sem CODTIPVENDA em produção) responde 409 "meio de pagamento indisponível"', async () => {
    const { controller, erp } = criarDepsOrder({ liberarProducaoMock: true });

    await expect(
      controller.create(
        pedidoOnline({ pagamento_online: 'boleto' }), // sem CODTIPVENDA de boleto
        criarSessao(),
      ),
    ).rejects.toThrow(new ConflictException('meio de pagamento indisponível'));

    expect(erp.escritas).toBe(0);
  });

  it('POST /orders com pagamento_online por vendedor ou empresa sem CNPJ responde 403 (D3)', async () => {
    const { controller, erp } = criarDepsOrder({ liberarProducaoMock: true });

    const vendedor = criarSessao({
      perfil: 'vendedor',
      codparc: null,
      codvend: 5,
      origemPedido: 'vendedor',
      podeAjustarPreco: true,
      documento: null,
    });

    await expect(controller.create(pedidoOnline(), vendedor)).rejects.toThrow(
      ForbiddenException,
    );

    const empresaSemCnpj = criarSessao({ documento: null });
    await expect(controller.create(pedidoOnline(), empresaSemCnpj)).rejects.toThrow(
      ForbiddenException,
    );

    expect(erp.escritas).toBe(0);
  });

  it('POST /orders sem pagamento_online mantém comportamento anterior para CODTIPVENDA comum (não grava em mercadopago_orders)', async () => {
    const { controller, erp, mpOrders } = criarDepsOrder();

    const resp = await controller.create(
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

    expect(resp.nunota).toBe(3369001);
    expect(erp.chamadas.incluir[0]).toMatchObject({ codtipvenda: 343 });
    expect(mpOrders.size).toBe(0);
  });

  it('F1: PATCH /orders/:n/itens, DELETE itens e DELETE /orders/:n respondem 409 enquanto houver pagamento pendente ou mercadopago_orders em andamento', async () => {
    const { orderService, erp, semearRascunho, mpOrders, mpPayments } = criarDepsOrder();
    semearRascunho(3369001);
    semearRascunho(3369002);

    // Caso 1: pagamento Pix pendente (cliente pagou R$100 e tenta subir o total do rascunho)
    mpPayments.push({ id: 1n, nunota: 3369001, status: 'pending' });

    await expect(
      orderService.alterarQuantidade(3369001, { sequencia: 1, quantidade: 50 }),
    ).rejects.toThrow(ConflictException);
    await expect(orderService.removerItem(3369001, 1)).rejects.toThrow(
      ConflictException,
    );
    await expect(orderService.descartar(3369001)).rejects.toThrow(
      new ConflictException(
        'Este pedido possui pagamento online em andamento ou aprovado e não pode ser descartado.',
      ),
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
        new ConflictException(
          'Este pedido possui pagamento online em andamento ou aprovado e não pode ser descartado.',
        ),
      );
    }

    expect(erp.escritas).toBe(0);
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
    expect(ligado.erp.escritas).toBe(0);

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
    expect(desligado.erp.escritas).toBe(0);

    // 3) POST /orders/:n/confirmar em pedido sem linha em mercadopago_orders,
    // mas gravado no ERP com CODTIPVENDA do MP -> 409 com chave desligada!
    desligado.semearRascunho(3369050, { codtipvenda: 102 });

    await expect(desligado.orderService.confirmar(3369050)).rejects.toThrow(
      ConflictException,
    );
    expect(desligado.envios.porNunota(3369050)!.enviado_em).toBeNull();
    expect(desligado.erp.escritas).toBe(0);
  });

  it('D4: POST /orders/:nunota/confirmar recusa pedido criado com pagamento_online e não marca enviado', async () => {
    const { orderService, erp, envios, semearRascunho, mpOrders } = criarDepsOrder();
    semearRascunho(3369001, { codtipvenda: 102 });
    mpOrders.set(3369001, {
      nunota: 3369001,
      codparc: 1234,
      metodo: 'pix',
      codtipvenda: 102,
      status: 'aguardando_pagamento',
      confirmado_erp_em: null,
    });

    await expect(orderService.confirmar(3369001)).rejects.toThrow(ConflictException);
    expect(envios.porNunota(3369001)!.enviado_em).toBeNull();
    expect(erp.escritas).toBe(0);
  });

  it('D4: confirmar() normal continua funcionando para pedido sem pagamento online (sem chamar o ERP)', async () => {
    const { orderService, erp, envios, semearRascunho } = criarDepsOrder();
    semearRascunho(3369001);

    const res = await orderService.confirmar(3369001);

    expect(res).toMatchObject({ nunota: 3369001, rascunho: false, pix: null });
    expect(envios.porNunota(3369001)!.enviado_em).toBeInstanceOf(Date);
    expect(erp.escritas).toBe(0);
    // Continua "a confirmar" no ERP: quem confirma é a empresa.
    expect(erp.pedidos.get(3369001)!.cab.statusnota).toBe('A');
  });

  it('F6: confirmarPagamentoOnline em nota já confirmada pela empresa (STATUSNOTA=L) devolve ja_confirmado e não chama o ERP', async () => {
    const { orderService, erp, envios, semearRascunho } = criarDepsOrder();
    semearRascunho(3369001, { codtipvenda: 102 });
    erp.confirmarNaEmpresa(3369001);

    const res = await orderService.confirmarPagamentoOnline(3369001);

    expect(res.ja_confirmado).toBe(true);
    expect(erp.escritas).toBe(0);
    // Encerra a edição no B2B mesmo assim.
    expect(envios.porNunota(3369001)!.enviado_em).toBeInstanceOf(Date);
  });

  it('confirmarPagamentoOnline encerra o rascunho sem chamar o ERP e é idempotente', async () => {
    const { orderService, erp, envios, semearRascunho } = criarDepsOrder();
    semearRascunho(3369001, { codtipvenda: 102 });

    const r1 = await orderService.confirmarPagamentoOnline(3369001);
    expect(r1.ja_confirmado).toBe(false);
    expect(r1.pedido).toMatchObject({ nunota: 3369001, rascunho: false });
    const enviadoEm = envios.porNunota(3369001)!.enviado_em;
    expect(enviadoEm).toBeInstanceOf(Date);

    const r2 = await orderService.confirmarPagamentoOnline(3369001);
    expect(r2.ja_confirmado).toBe(true);
    expect(envios.porNunota(3369001)!.enviado_em).toBe(enviadoEm);
    expect(erp.escritas).toBe(0);

    // Faturado também conta como já confirmado.
    semearRascunho(3369002, { codtipvenda: 102, dtfatur: '17/12/2026' });
    const r3 = await orderService.confirmarPagamentoOnline(3369002);
    expect(r3.ja_confirmado).toBe(true);
  });

  it('confirmarPagamentoOnline recusa nunota negativo e pedido inexistente', async () => {
    const { orderService } = criarDepsOrder();
    await expect(orderService.confirmarPagamentoOnline(-1)).rejects.toThrow(BadRequestException);
    await expect(orderService.confirmarPagamentoOnline(3369999)).rejects.toThrow(
      'Pedido não encontrado',
    );
  });

  it('resumoPagamento: dono, negociação, valor e se ainda aguarda o pagamento', async () => {
    const { orderService, erp, semearRascunho } = criarDepsOrder();
    semearRascunho(3369001, { codtipvenda: 102 });

    expect(await orderService.resumoPagamento(3369001)).toEqual({
      codparc: 1234,
      codtipvenda: 102,
      vlrnota: 250.5,
      aguardando: true,
    });

    await orderService.confirmarPagamentoOnline(3369001);
    expect((await orderService.resumoPagamento(3369001))!.aguardando).toBe(false);

    semearRascunho(3369002, { codtipvenda: 102 });
    erp.confirmarNaEmpresa(3369002);
    expect((await orderService.resumoPagamento(3369002))!.aguardando).toBe(false);

    expect(await orderService.resumoPagamento(3369999)).toBeNull();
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
      const { controller, erp } = criarDepsOrder({ liberarProducaoMock: true });
      const sessao = criarSessao();
      const uuid = randomUUID();

      const r1 = await controller.create(
        pedidoOnline({ uuid, revisao: 1, itens: [{ codprod: 100, quantidade: 2 }] }),
        sessao,
      );
      expect(r1.duplicado).toBe(false);
      expect((r1 as any).revisao).toBe(1);

      const r2 = await controller.create(
        pedidoOnline({ uuid, revisao: 1, itens: [{ codprod: 100, quantidade: 2 }] }),
        sessao,
      );
      expect(r2.duplicado).toBe(true);
      expect(r2.nunota).toBe(r1.nunota);
      expect((r2 as any).revisao).toBe(1);
      expect(erp.chamadas.incluir).toHaveLength(1);
      expect(erp.chamadas.alterar).toHaveLength(0);
    });

    it('refazer rascunho online sem pagamento ativo (aguardando_pagamento) altera o MESMO pedido, para outro online ou para tradicional', async () => {
      const { controller, erp, mpOrders } = criarDepsOrder({ liberarProducaoMock: true });
      const sessao = criarSessao();
      const uuid = randomUUID();

      // 1) Rascunho online rev=1 (POST /payments falha antes de gravar: sem linha em mercadopago_payments)
      const r1 = await controller.create(
        pedidoOnline({ uuid, revisao: 1, itens: [{ codprod: 100, quantidade: 2 }] }),
        sessao,
      );
      expect(r1.nunota).toBe(3369001);
      expect(mpOrders.get(3369001).status).toBe('aguardando_pagamento');

      // 2) Refaz online (cartão) com rev=2 -> PUT no mesmo 3369001; a trava volta a aguardar.
      const r2 = await controller.create(
        pedidoOnline({
          uuid,
          revisao: 2,
          pagamento_online: 'cartao',
          itens: [{ codprod: 100, quantidade: 3 }],
        }),
        sessao,
      );
      expect(r2.duplicado).toBe(false);
      expect(r2.nunota).toBe(3369001);
      expect((r2 as any).revisao).toBe(2);
      expect(erp.chamadas.alterar).toHaveLength(1);
      expect(erp.chamadas.alterar[0]).toMatchObject({ nunota: 3369001, corpo: { codtipvenda: 101 } });
      expect(mpOrders.get(3369001)).toMatchObject({
        status: 'aguardando_pagamento',
        metodo: 'cartao',
        codtipvenda: 101,
      });

      // 3) Refaz para fluxo tradicional (codtipvenda 343) com rev=3 -> PUT no mesmo pedido e a trava é cancelada.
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
      expect(r3.nunota).toBe(3369001);
      expect((r3 as any).revisao).toBe(3);
      expect(erp.chamadas.alterar).toHaveLength(2);
      expect(erp.chamadas.alterar[1].corpo.codtipvenda).toBe(343);
      expect(erp.pedidos.get(3369001)!.cab.codtipvenda).toBe(343);
      expect(mpOrders.get(3369001).status).toBe('cancelado');
      expect(erp.chamadas.incluir).toHaveLength(1);
    });

    // Suspeita de bug (order.service.ts, confirmar): a linha 'cancelado' em
    // mercadopago_orders do mesmo NUNOTA, que agora é alterado no lugar,
    // continua barrando o confirmar com 409. Marcado como `failing` até a
    // correção: quando passar a funcionar, troque para `it`.
    it('depois de migrar o rascunho online para tradicional no mesmo NUNOTA, confirmar funciona (sem 409)', async () => {
      const { controller, orderService } = criarDepsOrder({ liberarProducaoMock: true });
      const sessao = criarSessao();
      const uuid = randomUUID();

      await controller.create(pedidoOnline({ uuid, revisao: 1 }), sessao);
      const r2 = await controller.create(
        {
          uuid,
          revisao: 2,
          codparc: 1234,
          codvend: 5,
          codemp: 1,
          codtipvenda: 343,
          itens: [{ codprod: 100, quantidade: 1 }],
        },
        sessao,
      );

      await expect(orderService.confirmar(r2.nunota)).resolves.toBeDefined();
    });

    it('continua bloqueando (409) refazer de rascunho online que já possui pagamento pendente ou aprovado', async () => {
      const { controller, erp, mpPayments } = criarDepsOrder({ liberarProducaoMock: true });
      const sessao = criarSessao();
      const uuid = randomUUID();

      const r1 = await controller.create(
        pedidoOnline({ uuid, revisao: 1, itens: [{ codprod: 100, quantidade: 2 }] }),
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
      expect(erp.chamadas.alterar).toHaveLength(0);
      expect(erp.chamadas.incluir).toHaveLength(1);
    });
  });
});
