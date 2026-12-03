import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ConfigMercadoPago,
  Negociacao,
  PagamentoMercadoPago,
  PagamentosPedidoMercadoPago,
  Pedido,
  UsuarioSessao,
} from '@/lib/api/types';
import { ehEmpresaComCnpj } from '@/features/auth/vendedor';
import * as vendedorMod from '@/features/auth/vendedor';
import { ApiRequestError, normalizeError } from '@/lib/api/unwrap';
import { SessionProvider } from '@/features/auth/session-provider';
import { projetarSessaoPublica } from '@/features/auth/session-publica';
import { Checkout } from './checkout';
import { PagamentoPixMercadoPago } from './pagamento-pix-mp';
import { TEXTO_FAIXA_PEDIDO_TESTE } from './faixa-teste-mp';
import {
  MERCADOPAGO_SDK_URL,
  _resetarLoaderMercadoPagoParaTeste,
  type MercadoPagoInstance,
} from '@/lib/mercadopago/sdk';

const mockApiClient = vi.fn();
const mockClearCart = vi.fn();
let revisaoCartMock = 1;
const mockSincronizarRevisao = vi.fn((minima?: number) => {
  const alvo = typeof minima === 'number' && Number.isFinite(minima)
    ? Math.max(revisaoCartMock, Math.floor(minima))
    : revisaoCartMock + 1;
  revisaoCartMock = alvo;
  return revisaoCartMock;
});

vi.mock('@/lib/api/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

let sessaoDetalheMock: UsuarioSessao = sessaoEmpresa();

function renderCheckout(sessao: UsuarioSessao) {
  sessaoDetalheMock = sessao;
  return render(
    <SessionProvider initialSessao={projetarSessaoPublica(sessao)}>
      <Checkout filial={sessao.empresa.nomefantasia ?? sessao.empresa.razaosocial ?? null} />
    </SessionProvider>,
  );
}

vi.mock('@/features/cart/cart-provider', () => ({
  useCart: () => ({
    uuid: 'cart-uuid-teste',
    revisao: revisaoCartMock,
    hydrated: true,
    count: 1,
    subtotal: 250,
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
    add: vi.fn(),
    adicionarComAviso: vi.fn(),
    adicionarLoteComAviso: vi.fn(),
    remove: vi.fn(),
    setQty: vi.fn(),
    setItem: vi.fn(),
    setUnidade: vi.fn(),
    setPreco: vi.fn(),
    sincronizarRevisao: mockSincronizarRevisao,
    qtyOf: () => 2,
    clear: mockClearCart,
    trocarCliente: vi.fn(),
  }),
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

const NEGOCIACOES_MOCK: Negociacao[] = [
  {
    codtipvenda: 30,
    descricao: '28 dias boleto ERP',
    do_vendedor: true,
    pix: false,
    juro_no_preco: 0,
    desconto_maximo: 0,
    valor_maximo: null,
  },
];

const PEDIDO_MOCK: Pedido = {
  nunota: 90123,
  numnota: null,
  dtneg: '2026-12-02',
  codparc: 500,
  nomeparc: 'Auto Peças Exemplo Ltda',
  valor: 250,
  status: 'A',
  status_desc: 'Aberto',
  pendente: true,
  rascunho: true,
  itens: [],
};

function sessaoEmpresa(cnpj: string | null = '12345678000199'): UsuarioSessao {
  return {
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
      cgc_cpf: cnpj,
      email: 'compras@autopecas.example',
      telefone: '62999990000',
      codvend: 7,
      codtab: 1,
    },
  };
}

function sessaoVendedor(): UsuarioSessao {
  return {
    ...sessaoEmpresa('12345678000199'),
    perfil: { perfil_desc: 'Vendedor', perfil_valor: 'V' },
  };
}

function instalarMockApiBasico(
  configMp: ConfigMercadoPago | Error | null,
  extras?: (path: string, init?: { method?: string; body?: unknown }) => unknown,
) {
  mockApiClient.mockImplementation(
    async (path: string, init?: { method?: string; body?: unknown }) => {
      if (extras) {
        const custom = await extras(path, init);
        if (custom !== undefined) return custom;
      }
      if (path === '/gateway/sessao') return sessaoDetalheMock;
      if (path.startsWith('/negotiations')) return NEGOCIACOES_MOCK;
      if (path.includes('/cidades')) {
        return {
          uf: 'GO',
          cidades: [{ codcid: 1, nome: 'Goiânia' }],
        };
      }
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
      if (path.includes('/transportadoras') || path.includes('/frete')) {
        return [];
      }
      if (path === '/payments/mercadopago/config') {
        if (configMp instanceof Error) throw configMp;
        return configMp;
      }
      if (path === '/orders' && init?.method === 'POST') {
        return PEDIDO_MOCK;
      }
      return {};
    },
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

function criarPagamentoMock(
  parcial: Partial<PagamentoMercadoPago> & {
    metodo: PagamentoMercadoPago['metodo'];
    status: PagamentoMercadoPago['status'];
  },
): PagamentoMercadoPago {
  return {
    id: 1,
    mp_payment_id: 'mp-1001',
    nunota: PEDIDO_MOCK.nunota,
    status_detail: null,
    valor: 250,
    parcelas: 1,
    payment_method_id: parcial.metodo === 'pix' ? 'pix' : parcial.metodo === 'boleto' ? 'bolbradesco' : 'visa',
    pedido_confirmado: false,
    expira_em: null,
    aprovado_em: null,
    created_at: '2026-12-02T18:00:00.000Z',
    pix: null,
    boleto: null,
    ...parcial,
  };
}

describe('ehEmpresaComCnpj', () => {
  it('aceita apenas sessão de empresa com CNPJ de 14 dígitos', () => {
    expect(ehEmpresaComCnpj(sessaoEmpresa('12.345.678/0001-99'))).toBe(true);
    expect(ehEmpresaComCnpj(sessaoVendedor())).toBe(false);
    expect(ehEmpresaComCnpj(sessaoEmpresa('12345678901'))).toBe(false);
    expect(ehEmpresaComCnpj(sessaoEmpresa(null))).toBe(false);
    expect(ehEmpresaComCnpj(null)).toBe(false);
  });

  it('recusa SessaoPublica (PR #89, sem codparc/cgc_cpf) em tipo e em runtime', () => {
    const sessaoPublica = {
      nomeusu: 'AUTOPECAS',
      nomeusucplt: 'Auto Peças Exemplo Ltda',
      perfil: { perfil_valor: 'E' },
      customer: { nomeparc: 'Auto Peças Exemplo Ltda' },
    };

    // @ts-expect-error SessaoPublica (PR #89) não traz codparc/cgc_cpf; exige UsuarioSessao completa (useSessionDetalhe)
    const elegivel = ehEmpresaComCnpj(sessaoPublica);
    expect(elegivel).toBe(false);
  });
});

describe('Checkout — elegibilidade e contrato PR #93 do Mercado Pago', () => {
  beforeEach(() => {
    mockApiClient.mockReset();
    mockClearCart.mockReset();
    revisaoCartMock = 1;
    mockSincronizarRevisao.mockClear();
    _resetarLoaderMercadoPagoParaTeste();
    delete window.MercadoPago;
    document.head.innerHTML = '';
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('esconde Mercado Pago e não chama /payments/mercadopago/config para vendedor', async () => {
    instalarMockApiBasico({
      public_key: 'TEST-PUB-KEY',
      meios: { cartao: true, pix: true, boleto: true },
    });

    renderCheckout(sessaoVendedor());
    await irParaEtapaPagamento();

    expect(screen.queryByText(/Pagamento online \(Mercado Pago\)/i)).toBeNull();
    const chamouConfig = mockApiClient.mock.calls.some(
      ([path]) => path === '/payments/mercadopago/config',
    );
    expect(chamouConfig).toBe(false);
  });

  it('esconde Mercado Pago e não chama config para usuário sem CNPJ', async () => {
    instalarMockApiBasico({
      public_key: 'TEST-PUB-KEY',
      meios: { cartao: true, pix: true, boleto: true },
    });

    renderCheckout(sessaoEmpresa('12345678901'));
    await irParaEtapaPagamento();

    expect(screen.queryByText(/Pagamento online \(Mercado Pago\)/i)).toBeNull();
    const chamouConfig = mockApiClient.mock.calls.some(
      ([path]) => path === '/payments/mercadopago/config',
    );
    expect(chamouConfig).toBe(false);
  });

  it('esconde Mercado Pago quando nenhum meio está disponível no config (sem erro)', async () => {
    instalarMockApiBasico({
      public_key: null,
      meios: { cartao: false, pix: false, boleto: false },
      teste: false,
    });

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    expect(screen.queryByText(/Pagamento online \(Mercado Pago\)/i)).toBeNull();
    expect(screen.queryByText(TEXTO_FAIXA_PEDIDO_TESTE)).toBeNull();
    expect(screen.queryByText(/Não foi possível carregar as opções/i)).toBeNull();
    expect(screen.getByText('28 dias boleto ERP')).toBeTruthy();
  });

  it('exibe faixa PEDIDO DE TESTE na etapa de pagamento somente quando teste === true', async () => {
    instalarMockApiBasico({
      public_key: 'TEST-PUB-KEY',
      meios: { cartao: true, pix: true, boleto: false },
      teste: true,
    });

    const { unmount } = renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    expect(screen.getByText(TEXTO_FAIXA_PEDIDO_TESTE)).toBeTruthy();

    unmount();
    mockApiClient.mockReset();

    instalarMockApiBasico({
      public_key: 'APP_USR-PUB-KEY',
      meios: { cartao: true, pix: true, boleto: false },
      teste: false,
    });

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    expect(screen.getByText(/Pagamento online \(Mercado Pago\)/i)).toBeTruthy();
    expect(screen.queryByText(TEXTO_FAIXA_PEDIDO_TESTE)).toBeNull();
  });

  it('pedido de teste (nunota negativo) aprovado mostra faixa e "pedido de teste aprovado", sem link nem busca no ERP', async () => {
    const pedidoTeste: Pedido = {
      ...PEDIDO_MOCK,
      nunota: -101,
      teste: true,
    };

    const pixAprovadoTeste = criarPagamentoMock({
      id: 91,
      nunota: -101,
      metodo: 'pix',
      status: 'approved',
      status_detail: 'accredited',
      pedido_confirmado: false,
      teste: true,
    });

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: true, boleto: false },
        teste: true,
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') {
          return pedidoTeste;
        }
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          return pixAprovadoTeste;
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    // Faixa visível na etapa de pagamento
    expect(screen.getByText(TEXTO_FAIXA_PEDIDO_TESTE)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));

    await waitFor(() => {
      expect(screen.getByText(/pedido de teste aprovado/i)).toBeTruthy();
    });

    // Faixa literal também visível no resultado e status exibido
    expect(screen.getByText(TEXTO_FAIXA_PEDIDO_TESTE)).toBeTruthy();
    expect(screen.getByText(/Status: Pagamento aprovado/i)).toBeTruthy();

    // NÃO gera link para detalhe de pedido no ERP
    const linksPedidos = screen
      .queryAllByRole('link')
      .filter((a) => (a.getAttribute('href') ?? '').startsWith('/pedidos/'));
    expect(linksPedidos).toHaveLength(0);

    // NÃO faz GET/PATCH/DELETE em /orders/:nunota no ERP
    const buscouNoErp = mockApiClient.mock.calls.some(([path]) =>
      String(path).startsWith('/orders/'),
    );
    expect(buscouNoErp).toBe(false);
    expect(mockClearCart).toHaveBeenCalledTimes(1);
  });

  it('boleto em modo teste (nunota negativo) exibe faixa e não gera link para /pedidos/:nunota', async () => {
    const pedidoTeste: Pedido = {
      ...PEDIDO_MOCK,
      nunota: -202,
      teste: true,
    };

    const boletoTeste = criarPagamentoMock({
      id: 92,
      nunota: -202,
      metodo: 'boleto',
      status: 'pending',
      status_detail: 'pending_waiting_payment',
      teste: true,
      boleto: {
        url: 'https://www.mercadopago.com.br/payments/92/ticket',
        linha_digitavel: '23793381286000000000300000000400184340000025000',
        expira_em: '2026-12-09T23:59:59.000Z',
      },
    });

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: false, boleto: true },
        teste: true,
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') {
          return pedidoTeste;
        }
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          return boletoTeste;
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Boleto bancário/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Gerar boleto' }));

    await waitFor(() => {
      expect(screen.getByText('Boleto gerado')).toBeTruthy();
    });

    expect(screen.getByText(TEXTO_FAIXA_PEDIDO_TESTE)).toBeTruthy();
    const linksPedidos = screen
      .queryAllByRole('link')
      .filter((a) => (a.getAttribute('href') ?? '').startsWith('/pedidos/'));
    expect(linksPedidos).toHaveLength(0);

    const buscouNoErp = mockApiClient.mock.calls.some(([path]) =>
      String(path).startsWith('/orders/'),
    );
    expect(buscouNoErp).toBe(false);
  });

  it('exibe aviso amigável se falhar rede ao carregar config, mantendo negociações tradicionais', async () => {
    instalarMockApiBasico(new Error('Falha de conexão'));

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    expect(
      screen.getByText(/Não foi possível carregar as opções de pagamento online agora/i),
    ).toBeTruthy();
    expect(screen.getByText('28 dias boleto ERP')).toBeTruthy();
  });

  it('cria pedido com pagamento_online boleto sem codtipvenda, envia metodo="boleto" e não chama /confirmar', async () => {
    const boletoResp = criarPagamentoMock({
      id: 21,
      metodo: 'boleto',
      status: 'pending',
      status_detail: 'pending_waiting_payment',
      expira_em: '2026-12-09T23:59:59.000Z',
      boleto: {
        url: 'https://www.mercadopago.com.br/payments/123/ticket',
        linha_digitavel: '23793381286000000000300000000400184340000025000',
        expira_em: '2026-12-09T23:59:59.000Z',
      },
    });

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: false, boleto: true },
      },
      (path, init) => {
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          return boletoResp;
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    expect(document.querySelector(`script[src="${MERCADOPAGO_SDK_URL}"]`)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Boleto bancário/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Gerar boleto' }));

    await waitFor(() => {
      expect(screen.getByText('Boleto gerado')).toBeTruthy();
    });

    const postOrder = mockApiClient.mock.calls.find(
      ([path, init]) => path === '/orders' && (init as { method?: string })?.method === 'POST',
    );
    expect(postOrder).toBeTruthy();
    const orderBody = (postOrder?.[1] as { body: Record<string, unknown> }).body;
    expect(orderBody.pagamento_online).toBe('boleto');
    expect(orderBody.codtipvenda).toBeUndefined();

    const postMp = mockApiClient.mock.calls.find(
      ([path, init]) =>
        path === '/payments/mercadopago' && (init as { method?: string })?.method === 'POST',
    );
    expect((postMp?.[1] as { body: Record<string, unknown> }).body).toEqual({
      nunota: PEDIDO_MOCK.nunota,
      metodo: 'boleto',
    });

    const chamouConfirmar = mockApiClient.mock.calls.some(([path]) =>
      String(path).includes('/confirmar'),
    );
    expect(chamouConfirmar).toBe(false);

    expect(screen.getByText(/só é confirmado depois que o boleto for pago/i)).toBeTruthy();
    expect(screen.getByText('23793381286000000000300000000400184340000025000')).toBeTruthy();
    expect(screen.getByText('09/12/2026')).toBeTruthy();
    const linkBoleto = screen.getByRole('link', { name: /Abrir boleto/i });
    expect(linkBoleto.getAttribute('href')).toBe(
      'https://www.mercadopago.com.br/payments/123/ticket',
    );
    expect(mockClearCart).toHaveBeenCalledTimes(1);
  });

  it('cartão usa Secure Fields, envia payload plano do PR #93, permite nova tentativa no mesmo nunota e confirma ao aprovar', async () => {
    let binChangeCb: ((data: { bin?: string }) => void) | null = null;
    const createCardToken = vi.fn().mockResolvedValue({ id: 'tok_mock_123' });

    const mpInstanceMock: MercadoPagoInstance = {
      fields: {
        create: vi.fn((type) => ({
          mount: vi.fn().mockReturnThis(),
          unmount: vi.fn(),
          update: vi.fn(),
          on: vi.fn((ev: string, cb: (data: { bin?: string }) => void) => {
            if (type === 'cardNumber' && ev === 'binChange') {
              binChangeCb = cb;
            }
          }),
        })),
        createCardToken,
      },
      getPaymentMethods: vi.fn().mockResolvedValue({
        results: [
          {
            id: 'visa',
            name: 'Visa',
            issuer: { id: '24', name: 'Banco Exemplo' },
            settings: [{ security_code: { length: 3 } }],
          },
        ],
      }),
      getIssuers: vi.fn().mockResolvedValue([{ id: '24', name: 'Banco Exemplo' }]),
      getInstallments: vi.fn().mockResolvedValue([
        {
          payment_method_id: 'visa',
          payer_costs: [
            { installments: 1, recommended_message: '1x de R$ 250,00 sem juros' },
            { installments: 3, recommended_message: '3x de R$ 83,33 sem juros' },
          ],
        },
      ]),
      getIdentificationTypes: vi.fn().mockResolvedValue([
        { id: 'CNPJ', name: 'CNPJ' },
        { id: 'CPF', name: 'CPF' },
      ]),
    };

    window.MercadoPago = vi.fn(function () {
      return mpInstanceMock;
    }) as unknown as typeof window.MercadoPago;

    let tentativasPagamento = 0;
    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: true, pix: false, boleto: false },
      },
      (path, init) => {
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          tentativasPagamento += 1;
          if (tentativasPagamento === 1) {
            return criarPagamentoMock({
              id: 31,
              metodo: 'cartao',
              status: 'rejected',
              status_detail: 'cc_rejected_insufficient_amount',
              pedido_confirmado: false,
            });
          }
          return criarPagamentoMock({
            id: 32,
            metodo: 'cartao',
            status: 'approved',
            status_detail: 'accredited',
            pedido_confirmado: true,
          });
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Cartão de crédito/i }));

    await waitFor(() => {
      expect(screen.getByTestId('mp-secure-card-number')).toBeTruthy();
      expect(screen.getByTestId('mp-secure-expiration-date')).toBeTruthy();
      expect(screen.getByTestId('mp-secure-security-code')).toBeTruthy();
    });

    expect(screen.getByTestId('mp-secure-card-number').tagName).toBe('DIV');
    expect(screen.getByTestId('mp-secure-expiration-date').tagName).toBe('DIV');
    expect(screen.getByTestId('mp-secure-security-code').tagName).toBe('DIV');

    await act(async () => {
      binChangeCb?.({ bin: '411111' });
    });

    await waitFor(() => {
      expect(screen.getByText('3x de R$ 83,33 sem juros')).toBeTruthy();
    });

    fireEvent.change(screen.getByPlaceholderText('Como aparece no cartão'), {
      target: { value: 'JOAO SILVA' },
    });
    fireEvent.change(screen.getByLabelText('Parcelas'), {
      target: { value: '3' },
    });

    // 1ª tentativa: rejected
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com cartão' }));

    await waitFor(() => {
      expect(screen.getByText('Saldo ou limite insuficiente no cartão.')).toBeTruthy();
    });

    // 2ª tentativa: approved no MESMO pedido (apenas 1 POST /orders!)
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com cartão' }));

    await waitFor(() => {
      expect(screen.getByText('Pedido enviado')).toBeTruthy();
      expect(screen.getByText('Pagamento aprovado pelo Mercado Pago')).toBeTruthy();
    });
    expect(screen.queryByText(TEXTO_FAIXA_PEDIDO_TESTE)).toBeNull();

    const postsOrders = mockApiClient.mock.calls.filter(
      ([path, init]) => path === '/orders' && (init as { method?: string })?.method === 'POST',
    );
    expect(postsOrders).toHaveLength(1);

    const postsMp = mockApiClient.mock.calls.filter(
      ([path, init]) =>
        path === '/payments/mercadopago' && (init as { method?: string })?.method === 'POST',
    );
    expect(postsMp).toHaveLength(2);
    // Campos planos conforme CriarPagamentoMercadoPagoDto (forbidNonWhitelisted: true)
    expect((postsMp[1][1] as { body: Record<string, unknown> }).body).toEqual({
      nunota: PEDIDO_MOCK.nunota,
      metodo: 'cartao',
      token: 'tok_mock_123',
      payment_method_id: 'visa',
      issuer_id: '24',
      installments: 3,
    });
  });

  it('item 3: Checkout passa detalhe completo (useSessionDetalhe) com codparc e cgc_cpf para ehEmpresaComCnpj (nunca SessaoPublica)', async () => {
    const spyElegivel = vi.spyOn(vendedorMod, 'ehEmpresaComCnpj');
    instalarMockApiBasico({
      public_key: 'TEST-PUB-KEY',
      meios: { cartao: true, pix: true, boleto: false },
    });

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    expect(spyElegivel).toHaveBeenCalled();
    const chamadasNaoNulas = spyElegivel.mock.calls.filter(([arg]) => arg != null);
    expect(chamadasNaoNulas.length).toBeGreaterThan(0);
    for (const [arg] of chamadasNaoNulas) {
      expect(arg?.customer).toBeTruthy();
      expect(typeof arg?.customer?.codparc).toBe('number');
      expect(arg?.customer?.cgc_cpf).toBe('12345678000199');
    }
    expect(screen.getByText(/Pagamento online \(Mercado Pago\)/i)).toBeTruthy();
    spyElegivel.mockRestore();
  });

  it('item 1: gerar Pix pendente limpa o carrinho e mantém link /pedidos/:nunota para pedido normal', async () => {
    const pixPendente = criarPagamentoMock({
      id: 51,
      metodo: 'pix',
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
      pix: {
        qr_code: '000201-pix-pendente-normal',
        qr_code_base64: null,
        expira_em: '2026-12-02T20:30:00.000Z',
      },
    });

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: true, boleto: false },
      },
      (path, init) => {
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          return pixPendente;
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));

    await waitFor(() => {
      expect(screen.getByText('Pague com Pix')).toBeTruthy();
    });

    expect(mockClearCart).toHaveBeenCalledTimes(1);
    const linkPedido = screen.getByRole('link', { name: /Ver pedido/i });
    expect(linkPedido.getAttribute('href')).toBe(`/pedidos/${PEDIDO_MOCK.nunota}`);
  });

  it('item 1: gerar Pix pendente em pedido de teste (nunota < 0) limpa o carrinho e não gera link /pedidos/:nunota', async () => {
    const pedidoTeste: Pedido = {
      ...PEDIDO_MOCK,
      nunota: -305,
      teste: true,
    };
    const pixPendenteTeste = criarPagamentoMock({
      id: 52,
      nunota: -305,
      metodo: 'pix',
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
      teste: true,
      pix: {
        qr_code: '000201-pix-pendente-teste',
        qr_code_base64: null,
        expira_em: '2026-12-02T20:30:00.000Z',
      },
    });

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: true, boleto: false },
        teste: true,
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') return pedidoTeste;
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          return pixPendenteTeste;
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));

    await waitFor(() => {
      expect(screen.getByText('Pague com Pix')).toBeTruthy();
    });

    expect(mockClearCart).toHaveBeenCalledTimes(1);
    expect(screen.getByText(TEXTO_FAIXA_PEDIDO_TESTE)).toBeTruthy();
    const linksPedidos = screen
      .queryAllByRole('link')
      .filter((a) => (a.getAttribute('href') ?? '').startsWith('/pedidos/'));
    expect(linksPedidos).toHaveLength(0);
  });

  it('item 1 e 5: erro 409 exibe mensagem devolvida pela API (não a frase fixa) e oferece /pedidos/:nunota', async () => {
    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: true, boleto: false },
      },
      (path, init) => {
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          throw normalizeError(409, {
            status: 'exception',
            error: 'Este rascunho foi criado com outro CODTIPVENDA.',
            nunota: PEDIDO_MOCK.nunota,
          });
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));

    await waitFor(() => {
      expect(
        screen.getByText('Este rascunho foi criado com outro CODTIPVENDA.'),
      ).toBeTruthy();
    });

    expect(screen.queryByText(/Este pedido já está sendo enviado/i)).toBeNull();
    const linkPedido = screen.getByRole('link', {
      name: new RegExp(`Ver pedido ${PEDIDO_MOCK.nunota}`),
    });
    expect(linkPedido.getAttribute('href')).toBe(`/pedidos/${PEDIDO_MOCK.nunota}`);
  });

  it('item 1 e 5: erro 409 no envio tradicional mostra mensagem da API e não a frase fixa', async () => {
    instalarMockApiBasico(
      {
        public_key: null,
        meios: { cartao: false, pix: false, boleto: false },
      },
      (path, init) => {
        if (path === `/orders/${PEDIDO_MOCK.nunota}/confirmar` && init?.method === 'POST') {
          throw new ApiRequestError({
            status: 409,
            message: 'Este pedido já foi confirmado no ERP.',
          });
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByText('Este pedido já foi confirmado no ERP.')).toBeTruthy();
    });
    expect(screen.queryByText(/Este pedido já está sendo enviado/i)).toBeNull();
  });

  it('item 5: erro 409 em pedido de teste (nunota < 0) mostra mensagem da API sem link /pedidos/:nunota', async () => {
    const pedidoTeste: Pedido = { ...PEDIDO_MOCK, nunota: -501, teste: true };
    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: true, boleto: false },
        teste: true,
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') return pedidoTeste;
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          throw normalizeError(409, {
            status: 'exception',
            error: 'Já existe pagamento em andamento para este pedido de teste.',
            nunota: -501,
          });
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));

    await waitFor(() => {
      expect(
        screen.getByText('Já existe pagamento em andamento para este pedido de teste.'),
      ).toBeTruthy();
    });
    const linksPedidos = screen
      .queryAllByRole('link')
      .filter((a) => (a.getAttribute('href') ?? '').startsWith('/pedidos/'));
    expect(linksPedidos).toHaveLength(0);
  });

  it('item 5: erro 409 com pagamento pendente devolvido pela API exibe o pendente e permite abri-lo', async () => {
    const pixPendente = criarPagamentoMock({
      id: 77,
      metodo: 'pix',
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
      pix: {
        qr_code: '000201-pix-pendente-do-409',
        qr_code_base64: null,
        expira_em: '2026-12-02T20:30:00.000Z',
      },
    });

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: true, boleto: true },
      },
      (path, init) => {
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          throw normalizeError(409, {
            status: 'exception',
            error: 'Já existe um Pix pendente válido para este pedido.',
            nunota: PEDIDO_MOCK.nunota,
            pagamento_pendente: pixPendente,
          });
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Boleto bancário/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Gerar boleto' }));

    await waitFor(() => {
      expect(
        screen.getByText('Já existe um Pix pendente válido para este pedido.'),
      ).toBeTruthy();
    });
    expect(screen.getByText('000201-pix-pendente-do-409')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: new RegExp(`Ver pedido ${PEDIDO_MOCK.nunota}`) }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Ver pagamento pendente' }));
    await waitFor(() => {
      expect(screen.getByText('Pague com Pix')).toBeTruthy();
    });
    expect(mockClearCart).toHaveBeenCalledTimes(1);
  });

  it('item 5: após reload (nunota null), nunca envia POST /payments/mercadopago com método diferente do pedido duplicado', async () => {
    const pixPendenteExistente = criarPagamentoMock({
      id: 88,
      metodo: 'pix',
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
      pix: {
        qr_code: '000201-pix-ja-criado-antes-reload',
        qr_code_base64: null,
        expira_em: '2026-12-02T20:30:00.000Z',
      },
    });

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: true, boleto: true },
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') {
          return { ...PEDIDO_MOCK, duplicado: true };
        }
        if (path === `/payments/mercadopago/orders/${PEDIDO_MOCK.nunota}`) {
          return {
            nunota: PEDIDO_MOCK.nunota,
            status_pedido: 'aguardando_pagamento',
            pedido_confirmado: false,
            confirmado_erp_em: null,
            ultimo_pagamento: pixPendenteExistente,
            pagamentos: [pixPendenteExistente],
          } satisfies PagamentosPedidoMercadoPago;
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Boleto bancário/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Gerar boleto' }));

    await waitFor(() => {
      expect(screen.getByTestId('conflito-checkout')).toBeTruthy();
    });

    const chamouPostMp = mockApiClient.mock.calls.some(
      ([path, init]) =>
        path === '/payments/mercadopago' && (init as { method?: string })?.method === 'POST',
    );
    expect(chamouPostMp).toBe(false);
    expect(screen.getByText('000201-pix-ja-criado-antes-reload')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: new RegExp(`Ver pedido ${PEDIDO_MOCK.nunota}`) }),
    ).toBeTruthy();
  });

  it('item 5: quando POST /orders devolve pedido com pagamento_online diferente do escolhido, não chama POST /payments/mercadopago', async () => {
    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: true, boleto: true },
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') {
          return { ...PEDIDO_MOCK, duplicado: true, pagamento_online: 'pix' };
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Boleto bancário/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Gerar boleto' }));

    await waitFor(() => {
      expect(screen.getByTestId('conflito-checkout')).toBeTruthy();
    });

    const chamouPostMp = mockApiClient.mock.calls.some(
      ([path, init]) =>
        path === '/payments/mercadopago' && (init as { method?: string })?.method === 'POST',
    );
    expect(chamouPostMp).toBe(false);
  });

  it('item 4: parcelas exibem "valor estimado" antes do rascunho e atualizam para pedido.valor da API após rascunho (normal e pedido de teste)', async () => {
    let binChangeCb: ((data: { bin?: string }) => void) | null = null;
    const getInstallments = vi.fn().mockImplementation(async ({ amount }: { amount: string }) => [
      {
        payment_method_id: 'visa',
        payer_costs: [
          { installments: 1, recommended_message: `1x de R$ ${amount}` },
        ],
      },
    ]);

    const mpInstanceMock: MercadoPagoInstance = {
      fields: {
        create: vi.fn((type) => ({
          mount: vi.fn().mockReturnThis(),
          unmount: vi.fn(),
          update: vi.fn(),
          on: vi.fn((ev: string, cb: (data: { bin?: string }) => void) => {
            if (type === 'cardNumber' && ev === 'binChange') binChangeCb = cb;
          }),
        })),
        createCardToken: vi.fn().mockResolvedValue({ id: 'tok_mock_parcelas' }),
      },
      getPaymentMethods: vi.fn().mockResolvedValue({
        results: [{ id: 'visa', name: 'Visa', issuer: { id: '24', name: 'Banco' } }],
      }),
      getIssuers: vi.fn().mockResolvedValue([{ id: '24', name: 'Banco' }]),
      getInstallments,
      getIdentificationTypes: vi.fn().mockResolvedValue([{ id: 'CNPJ', name: 'CNPJ' }]),
    };

    window.MercadoPago = vi.fn(function () {
      return mpInstanceMock;
    }) as unknown as typeof window.MercadoPago;

    const pedidoTesteComImposto: Pedido = {
      ...PEDIDO_MOCK,
      nunota: -404,
      valor: 278.4,
      teste: true,
    };

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: true, pix: false, boleto: false },
        teste: true,
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') return pedidoTesteComImposto;
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          return criarPagamentoMock({
            id: 61,
            nunota: -404,
            metodo: 'cartao',
            status: 'rejected',
            status_detail: 'cc_rejected_other_reason',
            teste: true,
          });
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Cartão de crédito/i }));
    await waitFor(() => {
      expect(screen.getByTestId('mp-secure-card-number')).toBeTruthy();
    });

    // Antes de criar rascunho na API: indica claramente "valor estimado" e usa subtotal (250.00).
    expect(screen.getByText(/^valor estimado$/i)).toBeTruthy();

    await act(async () => {
      binChangeCb?.({ bin: '411111' });
    });
    await waitFor(() => {
      expect(getInstallments).toHaveBeenCalledWith(
        expect.objectContaining({ amount: '250.00', bin: '411111' }),
      );
    });

    fireEvent.change(screen.getByPlaceholderText('Como aparece no cartão'), {
      target: { value: 'MARIA TESTE' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com cartão' }));

    // Depois que POST /orders devolve pedido.valor (278.40), parcelas atualizam para o valor oficial da API.
    await waitFor(() => {
      expect(getInstallments).toHaveBeenCalledWith(
        expect.objectContaining({ amount: '278.40', bin: '411111' }),
      );
    });
    expect(screen.queryByText(/^valor estimado$/i)).toBeNull();
  });

  it('rodada 2 — item 1(i): reload + duplicado sem cobrança + escolha diferente refaz POST /orders com revisão+1 e só então chama POST /payments com nunota novo (e memoriza revisão para não repetir)', async () => {
    let binChangeCb: ((data: { bin?: string }) => void) | null = null;
    const mpInstanceMock: MercadoPagoInstance = {
      fields: {
        create: vi.fn((type) => ({
          mount: vi.fn().mockReturnThis(),
          unmount: vi.fn(),
          update: vi.fn(),
          on: vi.fn((ev: string, cb: (data: { bin?: string }) => void) => {
            if (type === 'cardNumber' && ev === 'binChange') binChangeCb = cb;
          }),
        })),
        createCardToken: vi.fn().mockResolvedValue({ id: 'tok_reload_dup' }),
      },
      getPaymentMethods: vi.fn().mockResolvedValue({
        results: [{ id: 'visa', name: 'Visa', issuer: { id: '24', name: 'Banco' } }],
      }),
      getIssuers: vi.fn().mockResolvedValue([{ id: '24', name: 'Banco' }]),
      getInstallments: vi.fn().mockResolvedValue([
        {
          payment_method_id: 'visa',
          payer_costs: [{ installments: 1, recommended_message: '1x de R$ 250,00 sem juros' }],
        },
      ]),
      getIdentificationTypes: vi.fn().mockResolvedValue([{ id: 'CNPJ', name: 'CNPJ' }]),
    };
    window.MercadoPago = vi.fn(function () {
      return mpInstanceMock;
    }) as unknown as typeof window.MercadoPago;

    const rascunhoNovo: Pedido = {
      ...PEDIDO_MOCK,
      nunota: 90999,
      valor: 262.5,
      duplicado: false,
    };

    const ordemChamadas: string[] = [];
    let postOrdersCount = 0;
    let postMpCount = 0;

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: true, pix: true, boleto: true },
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') {
          postOrdersCount += 1;
          const body = init.body as Record<string, unknown>;
          ordemChamadas.push(`POST /orders rev=${body.revisao} meio=${body.pagamento_online}`);
          if (postOrdersCount === 1) {
            // Simula rascunho antigo pré-reload (sem pagamento_online no retorno)
            return { ...PEDIDO_MOCK, nunota: 90123, duplicado: true };
          }
          return rascunhoNovo;
        }
        if (path === '/payments/mercadopago/orders/90123') {
          ordemChamadas.push('GET /payments/mercadopago/orders/90123');
          return {
            nunota: 90123,
            status_pedido: 'rascunho',
            pedido_confirmado: false,
            confirmado_erp_em: null,
            ultimo_pagamento: null,
            pagamentos: [],
          } satisfies PagamentosPedidoMercadoPago;
        }
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          postMpCount += 1;
          const body = init.body as Record<string, unknown>;
          ordemChamadas.push(`POST /payments nunota=${body.nunota} metodo=${body.metodo}`);
          if (postMpCount === 1) {
            return criarPagamentoMock({
              id: 101,
              nunota: 90999,
              metodo: 'cartao',
              status: 'rejected',
              status_detail: 'cc_rejected_insufficient_amount',
            });
          }
          return criarPagamentoMock({
            id: 102,
            nunota: 90999,
            metodo: 'cartao',
            status: 'approved',
            status_detail: 'accredited',
            pedido_confirmado: true,
          });
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Cartão de crédito/i }));
    await waitFor(() => {
      expect(screen.getByTestId('mp-secure-card-number')).toBeTruthy();
    });
    await act(async () => {
      binChangeCb?.({ bin: '411111' });
    });
    fireEvent.change(screen.getByPlaceholderText('Como aparece no cartão'), {
      target: { value: 'JOAO SILVA' },
    });

    // 1º clique após reload: rev 1 volta duplicado -> GET sem cobrança -> rev 2 -> POST /payments no 90999
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com cartão' }));
    await waitFor(() => {
      expect(screen.getByText('Saldo ou limite insuficiente no cartão.')).toBeTruthy();
    });

    expect(ordemChamadas).toEqual([
      'POST /orders rev=1 meio=cartao',
      'GET /payments/mercadopago/orders/90123',
      'POST /orders rev=2 meio=cartao',
      'POST /payments nunota=90999 metodo=cartao',
    ]);
    expect(mockSincronizarRevisao).toHaveBeenCalledWith(2);

    // 2º clique: revisão 2 já está na memória (lembrarRascunho), não repete POST /orders
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com cartão' }));
    await waitFor(() => {
      expect(screen.getByText('Pedido enviado')).toBeTruthy();
    });

    expect(ordemChamadas).toEqual([
      'POST /orders rev=1 meio=cartao',
      'GET /payments/mercadopago/orders/90123',
      'POST /orders rev=2 meio=cartao',
      'POST /payments nunota=90999 metodo=cartao',
      'POST /payments nunota=90999 metodo=cartao',
    ]);
  });

  it('rodada 2 — item 1(ii): falha no GET /payments/mercadopago/orders/:n para com erro visível, sem POST /payments, sem limpar carrinho e libera nova tentativa', async () => {
    let falharGet = true;
    let postOrdersCount = 0;

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: true, boleto: true },
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') {
          postOrdersCount += 1;
          const body = init.body as Record<string, unknown>;
          if (body.revisao === 1) {
            return { ...PEDIDO_MOCK, nunota: 90123, duplicado: true };
          }
          return { ...PEDIDO_MOCK, nunota: 90124, duplicado: false };
        }
        if (path === '/payments/mercadopago/orders/90123') {
          if (falharGet) {
            throw new ApiRequestError({
              status: 503,
              message: 'Serviço de pagamentos indisponível no momento.',
            });
          }
          return {
            nunota: 90123,
            status_pedido: 'rascunho',
            pedido_confirmado: false,
            confirmado_erp_em: null,
            ultimo_pagamento: null,
            pagamentos: [],
          } satisfies PagamentosPedidoMercadoPago;
        }
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          return criarPagamentoMock({
            id: 110,
            nunota: 90124,
            metodo: 'boleto',
            status: 'pending',
            boleto: {
              url: 'https://www.mercadopago.com.br/payments/110/ticket',
              linha_digitavel: '23793381286000000000300000000400184340000025000',
              expira_em: '2026-12-09T23:59:59.000Z',
            },
          });
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Boleto bancário/i }));
    const btnGerar = screen.getByRole('button', { name: 'Gerar boleto' }) as HTMLButtonElement;
    fireEvent.click(btnGerar);

    await waitFor(() => {
      expect(
        screen.getByText('Serviço de pagamentos indisponível no momento.'),
      ).toBeTruthy();
    });

    const chamouPostMpAntes = mockApiClient.mock.calls.some(
      ([path, init]) =>
        path === '/payments/mercadopago' && (init as { method?: string })?.method === 'POST',
    );
    expect(chamouPostMpAntes).toBe(false);
    expect(postOrdersCount).toBe(1);
    expect(mockClearCart).not.toHaveBeenCalled();
    expect(btnGerar.disabled).toBe(false);

    // Ao tentar novamente depois da recuperação do GET, refaz com revisão+1 e cobra no novo nunota
    falharGet = false;
    fireEvent.click(btnGerar);

    await waitFor(() => {
      expect(screen.getByText('Boleto gerado')).toBeTruthy();
    });

    const postMpDepois = mockApiClient.mock.calls.find(
      ([path, init]) =>
        path === '/payments/mercadopago' && (init as { method?: string })?.method === 'POST',
    );
    expect((postMpDepois?.[1] as { body: Record<string, unknown> }).body).toEqual({
      nunota: 90124,
      metodo: 'boleto',
    });
  });

  it('rodada 2 — item 1(iii): após reload, GET devolve cobrança pendente do mesmo meio => abre o pagamento pendente sem novo POST /payments', async () => {
    const pixPendenteMesmoMeio = criarPagamentoMock({
      id: 120,
      nunota: 90123,
      metodo: 'pix',
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
      pix: {
        qr_code: '000201-pix-pendente-mesmo-meio',
        qr_code_base64: null,
        expira_em: '2026-12-02T20:30:00.000Z',
      },
    });

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: true, boleto: true },
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') {
          return { ...PEDIDO_MOCK, nunota: 90123, duplicado: true };
        }
        if (path === '/payments/mercadopago/orders/90123') {
          return {
            nunota: 90123,
            status_pedido: 'aguardando_pagamento',
            pedido_confirmado: false,
            confirmado_erp_em: null,
            ultimo_pagamento: pixPendenteMesmoMeio,
            pagamentos: [pixPendenteMesmoMeio],
          } satisfies PagamentosPedidoMercadoPago;
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Pix/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com Pix' }));

    await waitFor(() => {
      expect(screen.getByText('Pague com Pix')).toBeTruthy();
    });

    expect(screen.getByText('000201-pix-pendente-mesmo-meio')).toBeTruthy();
    expect(mockClearCart).toHaveBeenCalledTimes(1);

    const postsOrders = mockApiClient.mock.calls.filter(
      ([path, init]) => path === '/orders' && (init as { method?: string })?.method === 'POST',
    );
    expect(postsOrders).toHaveLength(1);

    const chamouPostMp = mockApiClient.mock.calls.some(
      ([path, init]) =>
        path === '/payments/mercadopago' && (init as { method?: string })?.method === 'POST',
    );
    expect(chamouPostMp).toBe(false);
  });

  it('rodada 2 — item 1(c): se o 2º POST /orders (revisão+1) ainda devolver duplicado com meio diferente, mostra conflito e não cobra', async () => {
    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: true, boleto: true },
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') {
          const body = init.body as Record<string, unknown>;
          if (body.revisao === 1) {
            return { ...PEDIDO_MOCK, nunota: 90123, duplicado: true };
          }
          return {
            ...PEDIDO_MOCK,
            nunota: 90124,
            duplicado: true,
            pagamento_online: 'pix',
          };
        }
        if (path === '/payments/mercadopago/orders/90123') {
          return {
            nunota: 90123,
            status_pedido: 'rascunho',
            pedido_confirmado: false,
            confirmado_erp_em: null,
            ultimo_pagamento: null,
            pagamentos: [],
          } satisfies PagamentosPedidoMercadoPago;
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Boleto bancário/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Gerar boleto' }));

    await waitFor(() => {
      expect(screen.getByTestId('conflito-checkout')).toBeTruthy();
    });

    const chamouPostMp = mockApiClient.mock.calls.some(
      ([path, init]) =>
        path === '/payments/mercadopago' && (init as { method?: string })?.method === 'POST',
    );
    expect(chamouPostMp).toBe(false);
    expect(mockClearCart).not.toHaveBeenCalled();
  });

  it('rodada 2 — item 2: pedido de teste recusado no cartão e cliente troca para condição tradicional => refaz rascunho com revisão+1 e nunca chama POST /confirmar com nunota negativo', async () => {
    let binChangeCb: ((data: { bin?: string }) => void) | null = null;
    const mpInstanceMock: MercadoPagoInstance = {
      fields: {
        create: vi.fn((type) => ({
          mount: vi.fn().mockReturnThis(),
          unmount: vi.fn(),
          update: vi.fn(),
          on: vi.fn((ev: string, cb: (data: { bin?: string }) => void) => {
            if (type === 'cardNumber' && ev === 'binChange') binChangeCb = cb;
          }),
        })),
        createCardToken: vi.fn().mockResolvedValue({ id: 'tok_teste_recusado' }),
      },
      getPaymentMethods: vi.fn().mockResolvedValue({
        results: [{ id: 'visa', name: 'Visa', issuer: { id: '24', name: 'Banco' } }],
      }),
      getIssuers: vi.fn().mockResolvedValue([{ id: '24', name: 'Banco' }]),
      getInstallments: vi.fn().mockResolvedValue([
        {
          payment_method_id: 'visa',
          payer_costs: [{ installments: 1, recommended_message: '1x de R$ 250,00 sem juros' }],
        },
      ]),
      getIdentificationTypes: vi.fn().mockResolvedValue([{ id: 'CNPJ', name: 'CNPJ' }]),
    };
    window.MercadoPago = vi.fn(function () {
      return mpInstanceMock;
    }) as unknown as typeof window.MercadoPago;

    const pedidoTeste: Pedido = { ...PEDIDO_MOCK, nunota: -404, teste: true };
    const pedidoReal: Pedido = { ...PEDIDO_MOCK, nunota: 90555, teste: false };

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: true, pix: false, boleto: false },
        teste: true,
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') {
          const body = init.body as Record<string, unknown>;
          if (body.pagamento_online) return pedidoTeste;
          return pedidoReal;
        }
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          return criarPagamentoMock({
            id: 130,
            nunota: -404,
            metodo: 'cartao',
            status: 'rejected',
            status_detail: 'cc_rejected_insufficient_amount',
            teste: true,
          });
        }
        if (path === '/orders/90555/confirmar' && init?.method === 'POST') {
          return { ...pedidoReal, rascunho: false };
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Cartão de crédito/i }));
    await waitFor(() => {
      expect(screen.getByTestId('mp-secure-card-number')).toBeTruthy();
    });
    await act(async () => {
      binChangeCb?.({ bin: '411111' });
    });
    fireEvent.change(screen.getByPlaceholderText('Como aparece no cartão'), {
      target: { value: 'JOAO TESTE' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com cartão' }));

    await waitFor(() => {
      expect(screen.getByText('Saldo ou limite insuficiente no cartão.')).toBeTruthy();
    });

    // Cliente troca para condição tradicional e envia pedido
    fireEvent.click(screen.getByRole('button', { name: /28 dias boleto ERP/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(screen.getByText('Pedido enviado')).toBeTruthy();
    });

    // 2º POST /orders subiu com revisão+1 e codtipvenda (sem pagamento_online)
    const postsOrders = mockApiClient.mock.calls.filter(
      ([path, init]) => path === '/orders' && (init as { method?: string })?.method === 'POST',
    );
    expect(postsOrders).toHaveLength(2);
    const bodyTradicional = (postsOrders[1][1] as { body: Record<string, unknown> }).body;
    expect(bodyTradicional.revisao).toBe(2);
    expect(bodyTradicional.codtipvenda).toBe(30);
    expect(bodyTradicional.pagamento_online).toBeUndefined();

    // Nenhum POST /confirmar com nunota negativo
    const confirmarNegativo = mockApiClient.mock.calls.some(([path]) =>
      /\/orders\/-\d+\/confirmar/.test(String(path)),
    );
    expect(confirmarNegativo).toBe(false);
    expect(mockApiClient).toHaveBeenCalledWith('/orders/90555/confirmar', { method: 'POST' });
  });

  it('rodada 2 — item 2 (defesa em profundidade): enviar() tradicional nunca chama POST /orders/{nunota}/confirmar se o rascunho devolvido tiver nunota negativo', async () => {
    const pedidoTeste: Pedido = { ...PEDIDO_MOCK, nunota: -777, teste: true };
    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: false, boleto: false },
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') return pedidoTeste;
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));

    await waitFor(() => {
      expect(
        screen.getByText(/Não é possível confirmar um pedido de teste pelo envio tradicional/i),
      ).toBeTruthy();
    });

    const chamouConfirmar = mockApiClient.mock.calls.some(([path]) =>
      String(path).includes('/confirmar'),
    );
    expect(chamouConfirmar).toBe(false);
    expect(mockClearCart).not.toHaveBeenCalled();
  });

  it('rodada 2 — item 3: clicar em "Ver pagamento pendente" no banner de conflito limpa o carrinho', async () => {
    const pixPendente = criarPagamentoMock({
      id: 140,
      metodo: 'pix',
      status: 'pending',
      status_detail: 'pending_waiting_transfer',
      pix: {
        qr_code: '000201-pix-conflito-limpa-carrinho',
        qr_code_base64: null,
        expira_em: '2026-12-02T20:30:00.000Z',
      },
    });

    instalarMockApiBasico(
      {
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: false, pix: true, boleto: true },
      },
      (path, init) => {
        if (path === '/orders' && init?.method === 'POST') {
          return { ...PEDIDO_MOCK, duplicado: true };
        }
        if (path === `/payments/mercadopago/orders/${PEDIDO_MOCK.nunota}`) {
          return {
            nunota: PEDIDO_MOCK.nunota,
            status_pedido: 'aguardando_pagamento',
            pedido_confirmado: false,
            confirmado_erp_em: null,
            ultimo_pagamento: pixPendente,
            pagamentos: [pixPendente],
          } satisfies PagamentosPedidoMercadoPago;
        }
        return undefined;
      },
    );

    renderCheckout(sessaoEmpresa());
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Boleto bancário/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Gerar boleto' }));

    await waitFor(() => {
      expect(screen.getByTestId('conflito-checkout')).toBeTruthy();
    });
    expect(mockClearCart).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Ver pagamento pendente' }));
    await waitFor(() => {
      expect(screen.getByText('Pague com Pix')).toBeTruthy();
    });
    expect(mockClearCart).toHaveBeenCalledTimes(1);
  });
});

describe('PagamentoPixMercadoPago — QR Code, polling em /orders/:nunota e expiração', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockApiClient.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const PIX_INICIAL = criarPagamentoMock({
    id: 41,
    metodo: 'pix',
    status: 'pending',
    status_detail: 'pending_waiting_transfer',
    expira_em: '2026-12-02T20:30:00.000Z',
    pix: {
      qr_code: '00020126580014br.gov.bcb.pix0136chave-teste',
      qr_code_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
      expira_em: '2026-12-02T20:30:00.000Z',
    },
  });

  function envelopePedido(
    ultimo: PagamentoMercadoPago,
    confirmado = false,
  ): PagamentosPedidoMercadoPago {
    return {
      nunota: PEDIDO_MOCK.nunota,
      status_pedido: confirmado ? 'confirmado_erp' : 'aguardando_pagamento',
      pedido_confirmado: confirmado,
      confirmado_erp_em: confirmado ? '2026-12-02T18:05:00.000Z' : null,
      ultimo_pagamento: ultimo,
      pagamentos: [ultimo],
    };
  }

  it('exibe QR Code, copiar código e para o polling assim que o pagamento for aprovado', async () => {
    const onAprovado = vi.fn();
    mockApiClient
      .mockResolvedValueOnce(envelopePedido({ ...PIX_INICIAL, status: 'pending' }, false))
      .mockResolvedValueOnce(
        envelopePedido(
          { ...PIX_INICIAL, status: 'approved', pedido_confirmado: true },
          true,
        ),
      );

    render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessaoEmpresa())}>
        <PagamentoPixMercadoPago
          pedido={PEDIDO_MOCK}
          inicial={PIX_INICIAL}
          onAprovado={onAprovado}
          intervaloMs={1000}
          maxTentativas={10}
        />
      </SessionProvider>,
    );

    expect(screen.getByAltText('QR Code Pix')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copiar código/i })).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(mockApiClient).toHaveBeenCalledWith(
      `/payments/mercadopago/orders/${PEDIDO_MOCK.nunota}`,
      expect.anything(),
    );
    expect(mockApiClient).toHaveBeenCalledTimes(1);
    expect(onAprovado).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(mockApiClient).toHaveBeenCalledTimes(2);
    expect(onAprovado).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(mockApiClient).toHaveBeenCalledTimes(2);
  });

  it('para o polling imediatamente ao desmontar / sair da tela', async () => {
    mockApiClient.mockResolvedValue(envelopePedido({ ...PIX_INICIAL, status: 'pending' }, false));

    const { unmount } = render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessaoEmpresa())}>
        <PagamentoPixMercadoPago
          pedido={PEDIDO_MOCK}
          inicial={PIX_INICIAL}
          onAprovado={vi.fn()}
          intervaloMs={1000}
          maxTentativas={10}
        />
      </SessionProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(mockApiClient).toHaveBeenCalledTimes(1);

    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(mockApiClient).toHaveBeenCalledTimes(1);
  });

  it('ao expirar, para o polling e permite gerar novo Pix no mesmo nunota com metodo="pix"', async () => {
    mockApiClient.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (path === `/payments/mercadopago/orders/${PEDIDO_MOCK.nunota}`) {
        return envelopePedido({ ...PIX_INICIAL, status: 'expired' }, false);
      }
      if (path === '/payments/mercadopago' && init?.method === 'POST') {
        return {
          ...PIX_INICIAL,
          id: 42,
          status: 'pending',
          pix: {
            ...PIX_INICIAL.pix!,
            qr_code: '000201-novo-codigo-pix',
          },
        };
      }
      return PIX_INICIAL;
    });

    render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessaoEmpresa())}>
        <PagamentoPixMercadoPago
          pedido={PEDIDO_MOCK}
          inicial={PIX_INICIAL}
          onAprovado={vi.fn()}
          intervaloMs={1000}
          maxTentativas={10}
        />
      </SessionProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(screen.getByText(/Este código Pix expirou/i)).toBeTruthy();
    const btnNovo = screen.getByRole('button', { name: /Gerar novo Pix/i });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(mockApiClient).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.click(btnNovo);
      await Promise.resolve();
    });

    expect(mockApiClient).toHaveBeenCalledWith('/payments/mercadopago', {
      method: 'POST',
      body: { nunota: PEDIDO_MOCK.nunota, metodo: 'pix' },
    });
    expect(screen.getByText('000201-novo-codigo-pix')).toBeTruthy();
  });

  it('respeita o limite máximo de tentativas de polling e pausa automaticamente', async () => {
    mockApiClient.mockResolvedValue(envelopePedido({ ...PIX_INICIAL, status: 'pending' }, false));

    render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessaoEmpresa())}>
        <PagamentoPixMercadoPago
          pedido={PEDIDO_MOCK}
          inicial={PIX_INICIAL}
          onAprovado={vi.fn()}
          intervaloMs={500}
          maxTentativas={3}
        />
      </SessionProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(mockApiClient).toHaveBeenCalledTimes(3);
    expect(
      screen.getByText(/A verificação automática foi pausada após várias tentativas/i),
    ).toBeTruthy();
  });

  it('Pix de pedido de teste (nunota negativo) exibe faixa e não gera link para /pedidos/:nunota', () => {
    const pedidoTeste: Pedido = { ...PEDIDO_MOCK, nunota: -303, teste: true };
    const pixTeste: PagamentoMercadoPago = { ...PIX_INICIAL, nunota: -303, teste: true };

    render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessaoEmpresa())}>
        <PagamentoPixMercadoPago
          pedido={pedidoTeste}
          inicial={pixTeste}
          onAprovado={vi.fn()}
          intervaloMs={1000}
          maxTentativas={3}
        />
      </SessionProvider>,
    );

    expect(screen.getByText(TEXTO_FAIXA_PEDIDO_TESTE)).toBeTruthy();
    const linksPedidos = screen
      .queryAllByRole('link')
      .filter((a) => (a.getAttribute('href') ?? '').startsWith('/pedidos/'));
    expect(linksPedidos).toHaveLength(0);
  });
});
