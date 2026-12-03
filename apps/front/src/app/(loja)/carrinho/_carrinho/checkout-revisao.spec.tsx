// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ConfigMercadoPago,
  MeioPagamentoOnline,
  Negociacao,
  PagamentoMercadoPago,
  PagamentosPedidoMercadoPago,
  Pedido,
  UsuarioSessao,
} from '@/lib/api/types';
import { ApiRequestError } from '@/lib/api/unwrap';
import { SessionProvider } from '@/features/auth/session-provider';
import { projetarSessaoPublica } from '@/features/auth/session-publica';
import { CartProvider, type CartSnapshot } from '@/features/cart/cart-provider';
import { Checkout } from './checkout';

const mockApiClient = vi.fn();

vi.mock('@/lib/api/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const CART_UUID = '11111111-1111-4111-8111-111111111111';
const CODTIPVENDA_TRADICIONAL = 30;
const CODTIPVENDA_MP_PIX = 102;

const NEGOCIACOES_MOCK: Negociacao[] = [
  {
    codtipvenda: CODTIPVENDA_TRADICIONAL,
    descricao: '28 dias boleto ERP',
    do_vendedor: true,
    pix: false,
    juro_no_preco: 0,
    desconto_maximo: 0,
    valor_maximo: null,
  },
];

const SESSAO_EMPRESA: UsuarioSessao = {
  codusu: 10,
  nomeusu: 'AUTOPECAS',
  nomeusucplt: 'Auto Peças Exemplo Ltda',
  email: 'compras@autopecas.example',
  codvend: 7,
  perfil: { perfil_desc: 'B2B', perfil_valor: 'E' },
  empresa: {
    codemp: 1,
    cgc: '00000000000191',
    nomefantasia: 'Social Distribuidora',
    razaosocial: 'Social Distribuidora Ltda',
  },
  customer: {
    codparc: 500,
    nomeparc: 'Auto Peças Exemplo Ltda',
    razaosocial: 'Auto Peças Exemplo Ltda',
    cgc_cpf: '12345678000199',
    email: 'compras@autopecas.example',
    telefone: '62999990000',
    codvend: 7,
    codtab: 1,
  },
};

const CONFIG_MP: ConfigMercadoPago = {
  public_key: 'TEST-PUB-KEY',
  meios: { cartao: true, pix: true, boleto: true },
};

function seedCartStorage(revisao = 1) {
  const snapshot: CartSnapshot = {
    uuid: CART_UUID,
    revisao,
    itens: [
      {
        codprod: 101,
        descrprod: 'Filtro de óleo',
        referencia: 'FO-101',
        marca: 'Tecfil',
        unidade: 'PC',
        imagem: null,
        preco: 125,
        agrupamento_minimo: 1,
        quantidade: 2,
      },
    ],
  };
  localStorage.setItem('b2b-carrinho', JSON.stringify(snapshot));
}

function lerCartStorage(): CartSnapshot | null {
  const raw = localStorage.getItem('b2b-carrinho');
  return raw ? (JSON.parse(raw) as CartSnapshot) : null;
}

function renderComCartReal() {
  return render(
    <SessionProvider initialSessao={projetarSessaoPublica(SESSAO_EMPRESA)}>
      <CartProvider>
        <Checkout filial="Social Distribuidora" />
      </CartProvider>
    </SessionProvider>,
  );
}

async function irParaEtapaPagamento() {
  await waitFor(() => {
    expect((screen.getByRole('button', { name: 'Avançar' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });
  fireEvent.click(screen.getByRole('button', { name: 'Avançar' }));
  await waitFor(() => {
    expect(screen.getByText('Entrega')).toBeTruthy();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Avançar' }));
  await waitFor(() => {
    expect(screen.getByPlaceholderText(/Buscar condição/i)).toBeTruthy();
  });
}

type OrderSubmissionRow = {
  nunota: number;
  revisao: number;
  onlineMetodo: MeioPagamentoOnline | null;
  codtipvenda: number;
  teste: boolean;
};

/**
 * Simula fielmente a regra de idempotência `order_submissions(uuid, revisao)` +
 * `mercadopago_orders` + trava D4 do `/confirmar` da API.
 */
function criarServidorStateful(opcoes?: {
  incluirRevisaoNaResposta?: boolean;
  incluirPagamentoNaResposta?: boolean;
  falhasPagamentoAntesDeGravar?: number;
  pagamentoPendenteInicial?: PagamentoMercadoPago | null;
  modoTesteOnline?: boolean;
}) {
  const submissions = new Map<string, OrderSubmissionRow>();
  const mpOrders = new Map<
    number,
    { metodo: MeioPagamentoOnline; status: string; pagamentos: PagamentoMercadoPago[] }
  >();
  let proximoNunota = 90100;
  let proximoNunotaTeste = -10;
  let falhasRestantes = opcoes?.falhasPagamentoAntesDeGravar ?? 0;
  const incluirRevisao = opcoes?.incluirRevisaoNaResposta ?? false;
  const incluirPagamento = opcoes?.incluirPagamentoNaResposta ?? true;

  const historicoPostOrders: Array<{
    uuid: string;
    revisao: number;
    pagamento_online?: MeioPagamentoOnline;
    codtipvenda?: number;
    duplicado: boolean;
    nunota: number;
  }> = [];
  const historicoConfirmar: number[] = [];

  function montarPedido(row: OrderSubmissionRow, duplicado: boolean): Pedido {
    const base: Pedido = {
      nunota: row.nunota,
      numnota: null,
      dtneg: '2026-12-03',
      codparc: 500,
      nomeparc: 'Auto Peças Exemplo Ltda',
      valor: 250,
      status: 'A',
      status_desc: 'Aberto',
      pendente: true,
      rascunho: true,
      duplicado,
      teste: row.teste ? true : undefined,
      itens: [],
    };
    if (incluirPagamento && !row.teste) {
      base.pagamento = {
        codtipvenda: row.codtipvenda,
        descricao: row.onlineMetodo ? 'MP Online' : '28 dias boleto ERP',
      };
    }
    if (incluirRevisao) {
      base.revisao = row.revisao;
    }
    return base;
  }

  mockApiClient.mockImplementation(
    async (path: string, init?: { method?: string; body?: unknown }) => {
      if (path === '/gateway/sessao') return SESSAO_EMPRESA;
      if (path.startsWith('/negotiations')) return NEGOCIACOES_MOCK;
      if (path.includes('/cidades')) return { uf: 'GO', cidades: [{ codcid: 1, nome: 'Goiânia' }] };
      if (path.includes('/enderecos')) {
        return [
          {
            codcontato: null,
            descricao: 'Cadastro',
            cep: '74000000',
            logradouro: 'Rua Teste',
            numero: '100',
            complemento: null,
            bairro: 'Centro',
            codcid: 1,
            cidade: 'Goiânia',
            uf: 'GO',
          },
        ];
      }
      if (path.includes('/transportadoras') || path.includes('/frete')) return [];
      if (path === '/payments/mercadopago/config') {
        return opcoes?.modoTesteOnline ? { ...CONFIG_MP, teste: true } : CONFIG_MP;
      }

      if (path === '/orders' && init?.method === 'POST') {
        const body = init.body as {
          uuid: string;
          revisao?: number;
          pagamento_online?: MeioPagamentoOnline;
          codtipvenda?: number;
        };
        const revisao = body.revisao ?? 0;
        const anterior = submissions.get(body.uuid);

        if (anterior && revisao <= anterior.revisao) {
          historicoPostOrders.push({
            uuid: body.uuid,
            revisao,
            pagamento_online: body.pagamento_online,
            codtipvenda: body.codtipvenda,
            duplicado: true,
            nunota: anterior.nunota,
          });
          return montarPedido(anterior, true);
        }

        if (anterior) {
          const mpAnterior = mpOrders.get(anterior.nunota);
          const temAtivo = mpAnterior?.pagamentos.some((p) =>
            ['creating', 'pending', 'in_process', 'approved'].includes(p.status),
          );
          if (temAtivo) {
            throw new ApiRequestError({
              status: 409,
              message:
                'Este pedido possui pagamento online em andamento ou aprovado e não pode ser alterado.',
            });
          }
          if (mpAnterior) {
            mpAnterior.status = 'cancelado';
          }
        }

        const ehTeste = Boolean(body.pagamento_online && opcoes?.modoTesteOnline);
        const nunota = ehTeste ? (proximoNunotaTeste -= 1) : (proximoNunota += 1);
        const novaRow: OrderSubmissionRow = {
          nunota,
          revisao,
          onlineMetodo: body.pagamento_online ?? null,
          codtipvenda: body.pagamento_online
            ? CODTIPVENDA_MP_PIX
            : (body.codtipvenda ?? CODTIPVENDA_TRADICIONAL),
          teste: ehTeste,
        };
        submissions.set(body.uuid, novaRow);
        if (body.pagamento_online) {
          const pagamentosIniciais =
            opcoes?.pagamentoPendenteInicial != null
              ? [{ ...opcoes.pagamentoPendenteInicial, nunota }]
              : [];
          mpOrders.set(nunota, {
            metodo: body.pagamento_online,
            status: 'aguardando_pagamento',
            pagamentos: pagamentosIniciais,
          });
        }
        historicoPostOrders.push({
          uuid: body.uuid,
          revisao,
          pagamento_online: body.pagamento_online,
          codtipvenda: body.codtipvenda,
          duplicado: false,
          nunota,
        });
        return montarPedido(novaRow, false);
      }

      const matchConsultaMp = /^\/payments\/mercadopago\/orders\/(-?\d+)$/.exec(path);
      if (matchConsultaMp) {
        const nunota = Number(matchConsultaMp[1]);
        const mp = mpOrders.get(nunota);
        const ultimo = mp?.pagamentos[0] ?? null;
        return {
          nunota,
          status_pedido: mp?.status ?? null,
          pedido_confirmado: false,
          confirmado_erp_em: null,
          ultimo_pagamento: ultimo,
          pagamentos: mp?.pagamentos ?? [],
          teste: nunota < 0,
        } satisfies PagamentosPedidoMercadoPago;
      }

      if (path === '/payments/mercadopago' && init?.method === 'POST') {
        const body = init.body as { nunota: number; metodo: MeioPagamentoOnline };
        if (falhasRestantes > 0) {
          falhasRestantes -= 1;
          // Falha antes de gravar pagamento em mercadopago_payments
          throw new ApiRequestError({
            status: 503,
            message: 'Falha temporária no gateway antes de gravar o pagamento.',
          });
        }
        const mp = mpOrders.get(body.nunota);
        if (!mp || mp.status === 'cancelado' || mp.metodo !== body.metodo) {
          throw new ApiRequestError({
            status: 409,
            message: 'pedido não aceita este pagamento',
          });
        }
        const pag: PagamentoMercadoPago = {
          id: 500 + mp.pagamentos.length,
          mp_payment_id: `mp-${body.nunota}`,
          nunota: body.nunota,
          metodo: body.metodo,
          status: 'pending',
          status_detail: 'pending_waiting_transfer',
          valor: 250,
          parcelas: 1,
          payment_method_id: 'pix',
          pedido_confirmado: false,
          expira_em: '2026-12-09T23:59:59.000Z',
          aprovado_em: null,
          created_at: '2026-12-03T12:00:00.000Z',
          pix: {
            qr_code: `000201-pix-nunota-${body.nunota}`,
            qr_code_base64: null,
            expira_em: '2026-12-09T23:59:59.000Z',
          },
          boleto: null,
        };
        mp.pagamentos.unshift(pag);
        return pag;
      }

      const matchConfirmar = /^\/orders\/(-?\d+)\/confirmar$/.exec(path);
      if (matchConfirmar && init?.method === 'POST') {
        const nunota = Number(matchConfirmar[1]);
        historicoConfirmar.push(nunota);
        if (nunota < 0 || mpOrders.has(nunota)) {
          // D4: pedido online não pode ser confirmado pela rota manual
          throw new ApiRequestError({
            status: 409,
            message:
              'Pedido com pagamento online só pode ser confirmado após aprovação no Mercado Pago.',
          });
        }
        const row = [...submissions.values()].find((r) => r.nunota === nunota);
        return {
          ...(row ? montarPedido(row, false) : { nunota, rascunho: false }),
          rascunho: false,
        };
      }

      return {};
    },
  );

  return { submissions, mpOrders, historicoPostOrders, historicoConfirmar };
}

function criarMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('B2B-31 — Checkout com CartProvider real + localStorage (reloads e idempotência)', () => {
  beforeEach(() => {
    const storage = criarMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    Object.defineProperty(window, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
    mockApiClient.mockReset();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('critérios 1 e 2: duas falhas de POST /payments antes de gravar com reload entre elas => 3º clique no mesmo meio confirma sem editar o carrinho', async () => {
    seedCartStorage(1);
    const srv = criarServidorStateful({
      falhasPagamentoAntesDeGravar: 2,
      incluirRevisaoNaResposta: false,
    });

    // --- 1ª tentativa (antes do 1º reload): cria rascunho rev=1, POST /payments falha antes de gravar ---
    const r1 = renderComCartReal();
    await irParaEtapaPagamento();
    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));

    await waitFor(() => {
      expect(
        screen.getByText('Falha temporária no gateway antes de gravar o pagamento.'),
      ).toBeTruthy();
    });
    expect(lerCartStorage()?.revisao).toBe(1);

    // --- 1º reload ---
    r1.unmount();

    // --- 2ª tentativa (após 1º reload): rev=1 volta duplicado, refaz com rev=2 (persiste no storage), POST /payments falha de novo ---
    const r2 = renderComCartReal();
    await irParaEtapaPagamento();
    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));

    await waitFor(() => {
      expect(
        screen.getByText('Falha temporária no gateway antes de gravar o pagamento.'),
      ).toBeTruthy();
    });
    // Revisão 2 usada no refazer foi persistida no storage do carrinho!
    expect(lerCartStorage()?.revisao).toBe(2);

    // --- 2º reload ---
    r2.unmount();

    // --- 3ª tentativa (após 2º reload, sem editar o carrinho): rev=2 volta duplicado, refaz com rev=3 e confirma! ---
    renderComCartReal();
    await irParaEtapaPagamento();
    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));

    await waitFor(() => {
      expect(screen.getByText('Pague com Pix')).toBeTruthy();
    });

    expect(
      screen.queryByText(/Não foi possível confirmar o meio de pagamento do pedido duplicado/i),
    ).toBeNull();

    // Sequência exata de revisões: rev=1 (criou) -> reload -> rev=1 (dup) -> rev=2 (refez) -> reload -> rev=2 (dup) -> rev=3 (refez)
    expect(srv.historicoPostOrders.map((h) => [h.revisao, h.duplicado])).toEqual([
      [1, false],
      [1, true],
      [2, false],
      [2, true],
      [3, false],
    ]);
  });

  it('critério 3: após rascunho online + reload, fluxo tradicional refaz com revisão maior e confirma sem 409 no /confirmar (sem editar o carrinho)', async () => {
    seedCartStorage(1);
    const srv = criarServidorStateful({
      falhasPagamentoAntesDeGravar: 1,
      incluirPagamentoNaResposta: true,
    });

    // 1) Cria rascunho online (Pix) e falha no POST /payments
    const r1 = renderComCartReal();
    await irParaEtapaPagamento();
    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));

    await waitFor(() => {
      expect(
        screen.getByText('Falha temporária no gateway antes de gravar o pagamento.'),
      ).toBeTruthy();
    });
    const nunotaOnline = srv.historicoPostOrders[0].nunota;

    // 2) Reload da página
    r1.unmount();

    // 3) Sem editar o carrinho, cliente segue pelo fluxo tradicional ("Enviar pedido")
    renderComCartReal();
    await irParaEtapaPagamento();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByText('Pedido enviado')).toBeTruthy();
    });

    // POST /orders rev=1 (duplicado do online) -> refez com rev=2 (tradicional) -> /confirmar no nunota novo (nunca 409)
    expect(srv.historicoPostOrders.map((h) => [h.revisao, h.duplicado, h.pagamento_online ?? null])).toEqual([
      [1, false, 'pix'],
      [1, true, null],
      [2, false, null],
    ]);
    const nunotaTradicional = srv.historicoPostOrders[2].nunota;
    expect(nunotaTradicional).not.toBe(nunotaOnline);
    expect(srv.historicoConfirmar).toEqual([nunotaTradicional]);
  });

  it('critério 3 (variante sem pagamento no payload): detecta rascunho online pelo GET /payments/mercadopago/orders/:n e refaz sem 409', async () => {
    seedCartStorage(1);
    const srv = criarServidorStateful({
      falhasPagamentoAntesDeGravar: 1,
      incluirPagamentoNaResposta: false,
    });

    const r1 = renderComCartReal();
    await irParaEtapaPagamento();
    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));
    await waitFor(() => {
      expect(
        screen.getByText('Falha temporária no gateway antes de gravar o pagamento.'),
      ).toBeTruthy();
    });
    r1.unmount();

    renderComCartReal();
    await irParaEtapaPagamento();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByText('Pedido enviado')).toBeTruthy();
    });
    expect(srv.historicoPostOrders.map((h) => [h.revisao, h.duplicado])).toEqual([
      [1, false],
      [1, true],
      [2, false],
    ]);
    expect(srv.historicoConfirmar).toEqual([srv.historicoPostOrders[2].nunota]);
  });

  it('critério 3 (variante modo teste): após rascunho online de teste (nunota < 0) + reload, fluxo tradicional refaz com revisão maior e confirma no ERP sem 409', async () => {
    seedCartStorage(1);
    const srv = criarServidorStateful({
      falhasPagamentoAntesDeGravar: 1,
      modoTesteOnline: true,
    });

    const r1 = renderComCartReal();
    await irParaEtapaPagamento();
    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));
    await waitFor(() => {
      expect(
        screen.getByText('Falha temporária no gateway antes de gravar o pagamento.'),
      ).toBeTruthy();
    });
    expect(srv.historicoPostOrders[0].nunota).toBeLessThan(0);
    r1.unmount();

    renderComCartReal();
    await irParaEtapaPagamento();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByText('Pedido enviado')).toBeTruthy();
    });
    expect(srv.historicoConfirmar).toHaveLength(1);
    expect(srv.historicoConfirmar[0]).toBeGreaterThan(0);
  });

  it('critério 3 (segurança): se o rascunho online pré-reload já possui pagamento pendente, envio tradicional bloqueia com conflito e não cria pedido duplicado', async () => {
    seedCartStorage(1);
    const pixPendente: PagamentoMercadoPago = {
      id: 777,
      mp_payment_id: 'mp-pendente-777',
      nunota: 90101,
      metodo: 'pix',
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
      valor: 250,
      parcelas: 1,
      payment_method_id: 'pix',
      pedido_confirmado: false,
      expira_em: '2026-12-09T23:59:59.000Z',
      aprovado_em: null,
      created_at: '2026-12-03T12:00:00.000Z',
      pix: {
        qr_code: '000201-pix-pendente-ativo',
        qr_code_base64: null,
        expira_em: '2026-12-09T23:59:59.000Z',
      },
      boleto: null,
    };
    const srv = criarServidorStateful({
      falhasPagamentoAntesDeGravar: 1,
      pagamentoPendenteInicial: pixPendente,
    });

    const r1 = renderComCartReal();
    await irParaEtapaPagamento();
    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));
    await waitFor(() => {
      expect(
        screen.getByText('Falha temporária no gateway antes de gravar o pagamento.'),
      ).toBeTruthy();
    });
    r1.unmount();

    renderComCartReal();
    await irParaEtapaPagamento();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByTestId('conflito-checkout')).toBeTruthy();
    });
    expect(screen.getByText('000201-pix-pendente-ativo')).toBeTruthy();
    // NÃO refez o pedido nem chamou /confirmar!
    expect(srv.historicoPostOrders).toHaveLength(2);
    expect(srv.historicoConfirmar).toHaveLength(0);
  });

  it('critério 4: reenvio tradicional após queda de rede com a mesma revisão mantém duplicado: true sem criar pedido novo', async () => {
    seedCartStorage(1);
    const srv = criarServidorStateful({ incluirPagamentoNaResposta: true });

    // Simula queda de rede após o servidor já ter gravado o rascunho tradicional com rev=1
    srv.submissions.set(CART_UUID, {
      nunota: 90500,
      revisao: 1,
      onlineMetodo: null,
      codtipvenda: CODTIPVENDA_TRADICIONAL,
      teste: false,
    });

    renderComCartReal();
    await irParaEtapaPagamento();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByText('Pedido enviado')).toBeTruthy();
    });

    // Apenas 1 POST /orders com rev=1 devolvendo duplicado: true; nenhum pedido novo criado!
    expect(srv.historicoPostOrders).toEqual([
      {
        uuid: CART_UUID,
        revisao: 1,
        pagamento_online: undefined,
        codtipvenda: CODTIPVENDA_TRADICIONAL,
        duplicado: true,
        nunota: 90500,
      },
    ]);
    expect(srv.historicoConfirmar).toEqual([90500]);
  });
});
