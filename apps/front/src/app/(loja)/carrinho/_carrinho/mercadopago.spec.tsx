import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ConfigMercadoPago,
  Negociacao,
  PagamentoMercadoPago,
  Pedido,
  UsuarioSessao,
} from '@/lib/api/types';
import { ehEmpresaComCnpj } from '@/features/auth/vendedor';
import { Checkout } from './checkout';
import { PagamentoPixMercadoPago } from './pagamento-pix-mp';
import {
  MERCADOPAGO_SDK_URL,
  _resetarLoaderMercadoPagoParaTeste,
  type MercadoPagoInstance,
} from '@/lib/mercadopago/sdk';

const mockApiClient = vi.fn();
const mockClearCart = vi.fn();

vi.mock('@/lib/api/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

vi.mock('@/features/auth/session-provider', () => ({
  useSession: () => ({
    sessao: sessaoEmpresa(),
    setSessao: vi.fn(),
    recarregar: vi.fn(),
  }),
}));

vi.mock('@/features/cart/cart-provider', () => ({
  useCart: () => ({
    uuid: 'cart-uuid-teste',
    revisao: 1,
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
  mockApiClient.mockImplementation(async (path: string, init?: { method?: string; body?: unknown }) => {
    if (extras) {
      const custom = await extras(path, init);
      if (custom !== undefined) return custom;
    }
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
  });
}

async function irParaEtapaPagamento() {
  // Avança itens -> transporte -> pagamento
  fireEvent.click(screen.getByRole('button', { name: 'Avançar' }));
  await waitFor(() => {
    expect(screen.getByText('Entrega')).toBeTruthy();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Avançar' }));
  await waitFor(() => {
    expect(screen.getByPlaceholderText(/Buscar condição/i)).toBeTruthy();
  });
}

describe('ehEmpresaComCnpj', () => {
  it('aceita apenas sessão de empresa com CNPJ de 14 dígitos', () => {
    expect(ehEmpresaComCnpj(sessaoEmpresa('12.345.678/0001-99'))).toBe(true);
    expect(ehEmpresaComCnpj(sessaoVendedor())).toBe(false);
    expect(ehEmpresaComCnpj(sessaoEmpresa('12345678901'))).toBe(false);
    expect(ehEmpresaComCnpj(sessaoEmpresa(null))).toBe(false);
    expect(ehEmpresaComCnpj(null)).toBe(false);
  });
});

describe('Checkout — elegibilidade e visibilidade do Mercado Pago', () => {
  beforeEach(() => {
    mockApiClient.mockReset();
    mockClearCart.mockReset();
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
      habilitado: true,
      public_key: 'TEST-PUB-KEY',
      meios: { cartao: true, pix: true, boleto: true },
    });

    render(<Checkout sessao={sessaoVendedor()} />);
    await irParaEtapaPagamento();

    expect(screen.queryByText(/Pagamento online \(Mercado Pago\)/i)).toBeNull();
    const chamouConfig = mockApiClient.mock.calls.some(
      ([path]) => path === '/payments/mercadopago/config',
    );
    expect(chamouConfig).toBe(false);
  });

  it('esconde Mercado Pago e não chama config para usuário sem CNPJ', async () => {
    instalarMockApiBasico({
      habilitado: true,
      public_key: 'TEST-PUB-KEY',
      meios: { cartao: true, pix: true, boleto: true },
    });

    render(<Checkout sessao={sessaoEmpresa('12345678901')} />);
    await irParaEtapaPagamento();

    expect(screen.queryByText(/Pagamento online \(Mercado Pago\)/i)).toBeNull();
    const chamouConfig = mockApiClient.mock.calls.some(
      ([path]) => path === '/payments/mercadopago/config',
    );
    expect(chamouConfig).toBe(false);
  });

  it('esconde Mercado Pago quando config retorna habilitado: false (sem erro)', async () => {
    instalarMockApiBasico({
      habilitado: false,
      public_key: null,
      meios: { cartao: false, pix: false, boleto: false },
    });

    render(<Checkout sessao={sessaoEmpresa()} />);
    await irParaEtapaPagamento();

    expect(screen.queryByText(/Pagamento online \(Mercado Pago\)/i)).toBeNull();
    expect(screen.queryByText(/Não foi possível carregar as opções/i)).toBeNull();
    expect(screen.getByText('28 dias boleto ERP')).toBeTruthy();
  });

  it('exibe aviso amigável se falhar rede ao carregar config, mantendo negociações tradicionais', async () => {
    instalarMockApiBasico(new Error('Falha de conexão'));

    render(<Checkout sessao={sessaoEmpresa()} />);
    await irParaEtapaPagamento();

    expect(
      screen.getByText(/Não foi possível carregar as opções de pagamento online agora/i),
    ).toBeTruthy();
    expect(screen.getByText('28 dias boleto ERP')).toBeTruthy();
  });

  it('cria pedido com pagamento_online boleto sem codtipvenda e sem chamar /confirmar', async () => {
    const boletoResp: PagamentoMercadoPago = {
      id: 'mp-bol-1',
      nunota: PEDIDO_MOCK.nunota,
      meio: 'boleto',
      status: 'pendente',
      status_detail: 'pending_waiting_payment',
      pedido_confirmado: false,
      boleto: {
        url: 'https://www.mercadopago.com.br/payments/123/ticket',
        linha_digitavel: '23793381286000000000300000000400184340000025000',
        vencimento: '2026-12-09',
      },
    };

    instalarMockApiBasico(
      {
        habilitado: true,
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

    render(<Checkout sessao={sessaoEmpresa()} />);
    await irParaEtapaPagamento();

    // Cartão não habilitado não carrega script MP
    expect(document.querySelector(`script[src="${MERCADOPAGO_SDK_URL}"]`)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Boleto bancário/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Gerar boleto' }));

    await waitFor(() => {
      expect(screen.getByText('Boleto gerado')).toBeTruthy();
    });

    // Verifica POST /orders: tem pagamento_online='boleto' e NÃO tem codtipvenda
    const postOrder = mockApiClient.mock.calls.find(
      ([path, init]) => path === '/orders' && (init as { method?: string })?.method === 'POST',
    );
    expect(postOrder).toBeTruthy();
    const orderBody = (postOrder?.[1] as { body: Record<string, unknown> }).body;
    expect(orderBody.pagamento_online).toBe('boleto');
    expect(orderBody.codtipvenda).toBeUndefined();

    // NÃO chama /confirmar
    const chamouConfirmar = mockApiClient.mock.calls.some(([path]) =>
      String(path).includes('/confirmar'),
    );
    expect(chamouConfirmar).toBe(false);

    // Exibe aviso, linha digitável, vencimento e link do boleto
    expect(screen.getByText(/só é confirmado depois que o boleto for pago/i)).toBeTruthy();
    expect(screen.getByText('23793381286000000000300000000400184340000025000')).toBeTruthy();
    expect(screen.getByText('09/12/2026')).toBeTruthy();
    const linkBoleto = screen.getByRole('link', { name: /Abrir boleto/i });
    expect(linkBoleto.getAttribute('href')).toBe(
      'https://www.mercadopago.com.br/payments/123/ticket',
    );
    expect(mockClearCart).toHaveBeenCalledTimes(1);
  });

  it('cartão usa Secure Fields, permite nova tentativa no mesmo nunota se recusado e confirma ao aprovar', async () => {
    let binChangeCb: ((data: { bin?: string }) => void) | null = null;
    const createCardToken = vi.fn().mockResolvedValue({ id: 'tok_mock_123' });

    const mpInstanceMock: MercadoPagoInstance = {
      fields: {
        create: vi.fn((type) => {
          const field = {
            mount: vi.fn().mockReturnThis(),
            unmount: vi.fn(),
            update: vi.fn(),
            on: vi.fn((ev: string, cb: (data: { bin?: string }) => void) => {
              if (type === 'cardNumber' && ev === 'binChange') {
                binChangeCb = cb;
              }
            }),
          };
          return field;
        }),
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
        habilitado: true,
        public_key: 'TEST-PUB-KEY',
        meios: { cartao: true, pix: false, boleto: false },
      },
      (path, init) => {
        if (path === '/payments/mercadopago' && init?.method === 'POST') {
          tentativasPagamento += 1;
          if (tentativasPagamento === 1) {
            return {
              id: 'mp-card-1',
              nunota: PEDIDO_MOCK.nunota,
              meio: 'cartao',
              status: 'recusado',
              status_detail: 'cc_rejected_insufficient_amount',
              pedido_confirmado: false,
            } satisfies PagamentoMercadoPago;
          }
          return {
            id: 'mp-card-2',
            nunota: PEDIDO_MOCK.nunota,
            meio: 'cartao',
            status: 'aprovado',
            status_detail: 'accredited',
            pedido_confirmado: true,
          } satisfies PagamentoMercadoPago;
        }
        return undefined;
      },
    );

    render(<Checkout sessao={sessaoEmpresa()} />);
    await irParaEtapaPagamento();

    fireEvent.click(screen.getByRole('button', { name: /Cartão de crédito/i }));

    await waitFor(() => {
      expect(screen.getByTestId('mp-secure-card-number')).toBeTruthy();
      expect(screen.getByTestId('mp-secure-expiration-date')).toBeTruthy();
      expect(screen.getByTestId('mp-secure-security-code')).toBeTruthy();
    });

    // Nenhum input nativo recebe número, validade ou CVV (são divs dos Secure Fields)
    expect(screen.getByTestId('mp-secure-card-number').tagName).toBe('DIV');
    expect(screen.getByTestId('mp-secure-expiration-date').tagName).toBe('DIV');
    expect(screen.getByTestId('mp-secure-security-code').tagName).toBe('DIV');

    // Simula digitação do BIN dentro do iframe Secure Field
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

    // 1ª tentativa: recusada
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com cartão' }));

    await waitFor(() => {
      expect(screen.getByText('Saldo ou limite insuficiente no cartão.')).toBeTruthy();
    });

    // 2ª tentativa: aprovada no MESMO pedido (apenas 1 POST /orders!)
    fireEvent.click(screen.getByRole('button', { name: 'Pagar com cartão' }));

    await waitFor(() => {
      expect(screen.getByText('Pedido enviado')).toBeTruthy();
      expect(screen.getByText('Pagamento aprovado pelo Mercado Pago')).toBeTruthy();
    });

    const postsOrders = mockApiClient.mock.calls.filter(
      ([path, init]) => path === '/orders' && (init as { method?: string })?.method === 'POST',
    );
    expect(postsOrders).toHaveLength(1);

    const postsMp = mockApiClient.mock.calls.filter(
      ([path, init]) =>
        path === '/payments/mercadopago' && (init as { method?: string })?.method === 'POST',
    );
    expect(postsMp).toHaveLength(2);
    expect((postsMp[1][1] as { body: Record<string, unknown> }).body).toEqual({
      nunota: PEDIDO_MOCK.nunota,
      meio: 'cartao',
      cartao: {
        token: 'tok_mock_123',
        payment_method_id: 'visa',
        issuer_id: '24',
        installments: 3,
      },
    });
  });
});

describe('PagamentoPixMercadoPago — QR Code, polling e expiração', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockApiClient.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const PIX_INICIAL: PagamentoMercadoPago = {
    id: 'mp-pix-1',
    nunota: PEDIDO_MOCK.nunota,
    meio: 'pix',
    status: 'pendente',
    status_detail: 'pending_waiting_transfer',
    pedido_confirmado: false,
    pix: {
      copia_e_cola: '00020126580014br.gov.bcb.pix0136chave-teste',
      qr_code_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
      expira_em: '2026-12-02T20:30:00.000Z',
    },
  };

  it('exibe QR Code, copiar código e para o polling assim que o pagamento for aprovado', async () => {
    const onAprovado = vi.fn();
    mockApiClient
      .mockResolvedValueOnce({ ...PIX_INICIAL, status: 'pendente' })
      .mockResolvedValueOnce({
        ...PIX_INICIAL,
        status: 'aprovado',
        pedido_confirmado: true,
      });

    render(
      <PagamentoPixMercadoPago
        pedido={PEDIDO_MOCK}
        inicial={PIX_INICIAL}
        onAprovado={onAprovado}
        intervaloMs={1000}
        maxTentativas={10}
      />,
    );

    expect(screen.getByAltText('QR Code Pix')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copiar código/i })).toBeTruthy();

    // 1ª consulta -> pendente
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(mockApiClient).toHaveBeenCalledTimes(1);
    expect(onAprovado).not.toHaveBeenCalled();

    // 2ª consulta -> aprovado
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(mockApiClient).toHaveBeenCalledTimes(2);
    expect(onAprovado).toHaveBeenCalledTimes(1);

    // Após aprovação, polling NÃO deve fazer novas chamadas
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(mockApiClient).toHaveBeenCalledTimes(2);
  });

  it('para o polling imediatamente ao desmontar / sair da tela', async () => {
    mockApiClient.mockResolvedValue({ ...PIX_INICIAL, status: 'pendente' });

    const { unmount } = render(
      <PagamentoPixMercadoPago
        pedido={PEDIDO_MOCK}
        inicial={PIX_INICIAL}
        onAprovado={vi.fn()}
        intervaloMs={1000}
        maxTentativas={10}
      />,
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

  it('ao expirar, para o polling e permite gerar novo Pix no mesmo nunota', async () => {
    mockApiClient.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (path === `/payments/mercadopago/pedido/${PEDIDO_MOCK.nunota}`) {
        return { ...PIX_INICIAL, status: 'expirado' };
      }
      if (path === '/payments/mercadopago' && init?.method === 'POST') {
        return {
          ...PIX_INICIAL,
          id: 'mp-pix-2',
          status: 'pendente',
          pix: {
            ...PIX_INICIAL.pix!,
            copia_e_cola: '000201-novo-codigo-pix',
          },
        };
      }
      return PIX_INICIAL;
    });

    render(
      <PagamentoPixMercadoPago
        pedido={PEDIDO_MOCK}
        inicial={PIX_INICIAL}
        onAprovado={vi.fn()}
        intervaloMs={1000}
        maxTentativas={10}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(screen.getByText(/Este código Pix expirou/i)).toBeTruthy();
    const btnNovo = screen.getByRole('button', { name: /Gerar novo Pix/i });

    // Polling parou após expirar
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(mockApiClient).toHaveBeenCalledTimes(1);

    // Clicar em "Gerar novo Pix" chama POST /payments/mercadopago no mesmo nunota
    await act(async () => {
      fireEvent.click(btnNovo);
      await Promise.resolve();
    });

    expect(mockApiClient).toHaveBeenCalledWith('/payments/mercadopago', {
      method: 'POST',
      body: { nunota: PEDIDO_MOCK.nunota, meio: 'pix' },
    });
    expect(screen.getByText('000201-novo-codigo-pix')).toBeTruthy();
  });

  it('respeita o limite máximo de tentativas de polling e pausa automaticamente', async () => {
    mockApiClient.mockResolvedValue({ ...PIX_INICIAL, status: 'pendente' });

    render(
      <PagamentoPixMercadoPago
        pedido={PEDIDO_MOCK}
        inicial={PIX_INICIAL}
        onAprovado={vi.fn()}
        intervaloMs={500}
        maxTentativas={3}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(mockApiClient).toHaveBeenCalledTimes(3);
    expect(
      screen.getByText(/A verificação automática foi pausada após várias tentativas/i),
    ).toBeTruthy();
  });
});
