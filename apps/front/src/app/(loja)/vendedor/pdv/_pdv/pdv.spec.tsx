// @vitest-environment jsdom
import React, { useEffect, useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type {
  CidadesUf,
  EnderecoEntrega,
  Negociacao,
  OrcamentoDetalhe,
  Pedido,
  UsuarioSessao,
} from '@/lib/api/types';
import type { CartItem } from '@/features/cart/cart-provider';
import { SessionProvider } from '@/features/auth/session-provider';
import { projetarSessaoPublica } from '@/features/auth/session-publica';
import { Pdv } from './pdv';

const apiClientMock = vi.fn();

vi.mock('@/lib/api/client', () => ({
  apiClient: (...args: unknown[]) => apiClientMock(...args),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock('@/features/auth/actions', () => ({
  pararAtendimento: vi.fn(),
}));

type CartMock = {
  uuid: string;
  revisao: number;
  clear: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  setQty: ReturnType<typeof vi.fn>;
  setUnidade: ReturnType<typeof vi.fn>;
  setPreco: ReturnType<typeof vi.fn>;
  count: number;
  itens: CartItem[];
  subtotal: number;
};

function criarCartMock(itens: CartItem[] = []): CartMock {
  const subtotal = itens.reduce((s, i) => s + (i.preco ?? 0) * i.quantidade, 0);
  return {
    uuid: 'uuid-pedido-pdv-teste',
    revisao: 1,
    clear: vi.fn(),
    remove: vi.fn(),
    setQty: vi.fn(),
    setUnidade: vi.fn(),
    setPreco: vi.fn(),
    count: itens.length,
    itens,
    subtotal,
  };
}

let cartMock: CartMock = criarCartMock();

vi.mock('@/features/cart/cart-provider', () => ({
  useCart: () => cartMock,
}));

vi.mock('@/lib/orcamento-pdf', () => ({
  compartilharOuBaixarOrcamento: vi.fn().mockResolvedValue(undefined),
}));

let montagensCliente = 0;
let montagensProdutos = 0;
let montagensPedido = 0;

vi.mock('./cliente', () => ({
  ClientePdv: ({ cliente }: { cliente: { nomeparc?: string | null } | null }) => {
    useEffect(() => {
      montagensCliente += 1;
    }, []);
    return <div data-testid="cliente-pdv">{cliente?.nomeparc ?? 'sem-cliente'}</div>;
  },
}));

vi.mock('./produtos', () => ({
  ProdutosPdv: () => {
    const [busca, setBusca] = useState('');
    useEffect(() => {
      montagensProdutos += 1;
    }, []);
    return (
      <input
        aria-label="Busca PDV"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
      />
    );
  },
}));

vi.mock('./pedido', async (importOriginal) => {
  const original = await importOriginal<typeof import('./pedido')>();
  const PedidoReal = original.PedidoPdv;
  return {
    ...original,
    PedidoPdv: (props: React.ComponentProps<typeof PedidoReal>) => {
      useEffect(() => {
        montagensPedido += 1;
      }, []);
      return <PedidoReal {...props} />;
    },
  };
});

beforeAll(() => {
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = vi.fn();
  }
});

function criarSessaoVendedor(codparc: number, nomeparc: string): UsuarioSessao {
  return {
    codusu: 100,
    nomeusu: 'VENDEDOR_PDV',
    nomeusucplt: 'Vendedor Teste',
    email: 'vendedor@exemplo.invalid',
    codvend: 77,
    perfil: { perfil_desc: 'Vendedor', perfil_valor: 'V' },
    empresa: {
      codemp: 1,
      cgc: '00000000000191',
      nomefantasia: 'Matriz',
      razaosocial: 'Distribuidora Exemplo',
    },
    customer: {
      codparc,
      nomeparc,
      razaosocial: nomeparc,
      cgc_cpf: '12345678000199',
      email: null,
      telefone: null,
      codvend: 77,
      codtab: 1,
    },
  };
}

function criarItemPadrao(): CartItem {
  return {
    codprod: 5001,
    descrprod: 'Filtro de óleo',
    referencia: 'FO-5001',
    marca: 'Marca Teste',
    unidade: 'UN',
    imagem: null,
    preco: 45,
    agrupamento_minimo: 1,
    quantidade: 2,
  };
}

const negociacoesPadrao: Negociacao[] = [
  {
    codtipvenda: 10,
    descricao: 'À vista',
    do_vendedor: true,
    pix: false,
    juro_no_preco: 0,
    desconto_maximo: 0,
    valor_maximo: null,
  },
];

function configurarApiPdv(sessoes: Array<UsuarioSessao | Promise<UsuarioSessao>>) {
  let idxSessao = 0;

  apiClientMock.mockImplementation((path: string, init?: { method?: string; body?: Record<string, unknown> }) => {
    if (path === '/gateway/sessao') {
      const resposta = sessoes[idxSessao];
      idxSessao += 1;
      return Promise.resolve(resposta);
    }
    if (path.startsWith('/negotiations')) {
      return Promise.resolve(negociacoesPadrao);
    }
    const matchEndereco = path.match(/^\/customers\/(\d+)\/enderecos$/);
    if (matchEndereco) {
      const codparc = Number(matchEndereco[1]);
      const enderecos: EnderecoEntrega[] = [
        {
          codcontato: null,
          descricao: `Cadastro ${codparc}`,
          cep: '74000000',
          logradouro: `Rua Cliente ${codparc}`,
          numero: '100',
          complemento: null,
          bairro: 'Centro',
          codcid: 1,
          cidade: 'Goiânia',
          uf: 'GO',
        },
      ];
      // Resposta assíncrona (macrotask), como no fetch real, para permitir que
      // o reset de `endereco` do PedidoPdv seja aplicado antes da seleção padrão.
      return new Promise((resolve) => setTimeout(() => resolve(enderecos), 0));
    }
    if (/^\/customers\/\d+\/cidades$/.test(path)) {
      const cidades: CidadesUf = {
        uf: 'GO',
        cidades: [{ codcid: 1, nome: 'Goiânia' }],
      };
      return Promise.resolve(cidades);
    }
    if (path.startsWith('/carriers/opcoes')) {
      return Promise.resolve([]);
    }
    if (path === '/orders' && init?.method === 'POST') {
      const codparc = Number(init.body?.codparc ?? 0);
      const pedido: Pedido = {
        nunota: 9001,
        numnota: null,
        dtneg: '2026-12-02',
        codparc,
        nomeparc: `Cliente ${codparc}`,
        valor: 90,
        status: 'P',
        status_desc: 'Pendente',
        pendente: true,
        rascunho: true,
      };
      return Promise.resolve(pedido);
    }
    if (path === '/orders/9001/confirmar' && init?.method === 'POST') {
      const pedidoConfirmado: Pedido = {
        nunota: 9001,
        numnota: null,
        dtneg: '2026-12-02',
        codparc: 202,
        nomeparc: 'Oficina Beta',
        valor: 90,
        status: 'P',
        status_desc: 'Incluído',
        pendente: false,
        rascunho: false,
      };
      return Promise.resolve(pedidoConfirmado);
    }
    if (path === '/orcamentos' && init?.method === 'POST') {
      const codparc = Number(init.body?.codparc ?? 0);
      const orcamento: OrcamentoDetalhe = {
        id: 3001,
        codvend: 77,
        vendedor_nome: 'Vendedor Teste',
        codemp: 1,
        codparc,
        cliente_razao_social: `Cliente ${codparc}`,
        cliente_nome: `Cliente ${codparc}`,
        cliente_cnpj: '12345678000199',
        prazo_venda: 'À vista',
        total_itens: 1,
        total_pecas: 2,
        valor_total: 90,
        created_at: '2026-12-02T20:00:00.000Z',
        vendedor_email: 'vendedor@exemplo.invalid',
        cliente_ie: null,
        cliente_email: null,
        cliente_perfil: null,
        cliente_endereco: null,
        codtipvenda: 10,
        codcontato_entrega: null,
        cidade_entrega: 'Goiânia',
        codparctransp: null,
        transportadora: null,
        tipo_frete: null,
        observacao: null,
        valor_produtos: 90,
        valor_desconto: 0,
        valor_com_desconto: 90,
        valor_frete: 0,
        despesas_acessorias: 0,
        valor_icms_st: 0,
        itens: [],
      };
      return Promise.resolve(orcamento);
    }
    return Promise.reject(new Error(`Rota não esperada no teste: ${path}`));
  });
}

describe('Pdv — recarga da sessão sem desmontar filhos (B2B-22) e bloqueio de envio durante recarga (B2B-28)', () => {
  afterEach(() => {
    cleanup();
    apiClientMock.mockReset();
    cartMock = criarCartMock();
    montagensCliente = 0;
    montagensProdutos = 0;
    montagensPedido = 0;
  });

  it('mostra carregando apenas na 1ª carga e mantém ClientePdv, ProdutosPdv e PedidoPdv montados na recarga', async () => {
    const sessao1 = criarSessaoVendedor(101, 'Oficina Alfa');
    const sessao2 = criarSessaoVendedor(202, 'Oficina Beta');

    let resolverSegundaCarga!: (valor: UsuarioSessao) => void;
    const promessaSegundaCarga = new Promise<UsuarioSessao>((resolve) => {
      resolverSegundaCarga = resolve;
    });

    configurarApiPdv([sessao1, promessaSegundaCarga]);

    const { rerender } = render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao1)}>
        <Pdv />
      </SessionProvider>,
    );

    // 1ª carga (sem detalhe ainda): mostra carregamento inicial
    expect(screen.getByText('Carregando dados do atendimento…')).toBeTruthy();
    expect(screen.queryByTestId('cliente-pdv')).toBeNull();

    // Após 1ª carga: os três componentes montam uma única vez
    await waitFor(() => {
      expect(screen.getByTestId('cliente-pdv').textContent).toBe('Oficina Alfa');
      expect(montagensCliente).toBe(1);
      expect(montagensProdutos).toBe(1);
      expect(montagensPedido).toBe(1);
    });

    // Usuário digita busca e observação
    const inputBusca = screen.getByLabelText('Busca PDV') as HTMLInputElement;
    const textareaObs = screen.getByLabelText('Observação do pedido (opcional)') as HTMLTextAreaElement;
    fireEvent.change(inputBusca, { target: { value: 'filtro de óleo' } });
    fireEvent.change(textareaObs, { target: { value: 'entregar pela manhã' } });

    // Simula router.refresh() entregando nova initialSessao (dispara recarga de /gateway/sessao)
    rerender(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao2)}>
        <Pdv />
      </SessionProvider>,
    );

    // Durante a recarga: indicador discreto aparece, mas os três filhos NÃO desmontam
    expect(await screen.findByText('Atualizando dados do atendimento…')).toBeTruthy();
    expect(screen.queryByText('Carregando dados do atendimento…')).toBeNull();
    expect(screen.getByTestId('cliente-pdv')).toBeTruthy();
    expect((screen.getByLabelText('Busca PDV') as HTMLInputElement).value).toBe('filtro de óleo');
    expect((screen.getByLabelText('Observação do pedido (opcional)') as HTMLTextAreaElement).value).toBe(
      'entregar pela manhã',
    );
    expect(montagensCliente).toBe(1);
    expect(montagensProdutos).toBe(1);
    expect(montagensPedido).toBe(1);

    // Ao finalizar a recarga: atualiza o cliente mantendo os três montados (zero remontagens)
    resolverSegundaCarga(sessao2);

    await waitFor(() => {
      expect(screen.getByTestId('cliente-pdv').textContent).toBe('Oficina Beta');
      expect(screen.queryByText('Atualizando dados do atendimento…')).toBeNull();
    });
    expect((screen.getByLabelText('Busca PDV') as HTMLInputElement).value).toBe('filtro de óleo');
    expect((screen.getByLabelText('Observação do pedido (opcional)') as HTMLTextAreaElement).value).toBe(
      'entregar pela manhã',
    );
    expect(montagensCliente).toBe(1);
    expect(montagensProdutos).toBe(1);
    expect(montagensPedido).toBe(1);
  });

  it('exibe erro explícito com opção de tentar novamente quando a 1ª carga falha', async () => {
    const sessao1 = criarSessaoVendedor(101, 'Oficina Alfa');
    apiClientMock.mockRejectedValueOnce(new Error('Falha ao consultar sessão'));

    render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao1)}>
        <Pdv />
      </SessionProvider>,
    );

    expect(await screen.findByText('Falha ao consultar sessão')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
  });

  it('desabilita Enviar e Orçamento e bloqueia F2 durante recarga da sessão, reabilitando com codparc novo para Enviar', async () => {
    cartMock = criarCartMock([criarItemPadrao()]);

    const sessao1 = criarSessaoVendedor(101, 'Oficina Alfa');
    const sessao2 = criarSessaoVendedor(202, 'Oficina Beta');

    let resolverSegundaCarga!: (valor: UsuarioSessao) => void;
    const promessaSegundaCarga = new Promise<UsuarioSessao>((resolve) => {
      resolverSegundaCarga = resolve;
    });

    configurarApiPdv([sessao1, promessaSegundaCarga]);

    const { rerender } = render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao1)}>
        <Pdv />
      </SessionProvider>,
    );

    await screen.findByText(/Rua Cliente 101/);

    // Seleciona forma de pagamento para que o pedido esteja pronto para envio
    const inputPagamento = screen.getByPlaceholderText('Forma de pagamento (nome ou código)');
    fireEvent.focus(inputPagamento);
    fireEvent.click(await screen.findByText('À vista'));

    const botaoEnviar = screen.getByRole('button', { name: 'Finalizar pedido (F2)' }) as HTMLButtonElement;
    const botaoOrcamento = screen.getByRole('button', { name: 'Orçamento' }) as HTMLButtonElement;
    expect(botaoEnviar.disabled).toBe(false);
    expect(botaoOrcamento.disabled).toBe(false);

    // Dispara recarga da sessão (troca de cliente via router.refresh)
    rerender(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao2)}>
        <Pdv />
      </SessionProvider>,
    );

    expect(await screen.findByText('Atualizando dados do atendimento…')).toBeTruthy();
    expect(botaoEnviar.disabled).toBe(true);
    expect(botaoOrcamento.disabled).toBe(true);

    // Tentativas de clique em Enviar, Orçamento e atalho F2 durante a recarga não enviam nada
    fireEvent.click(botaoEnviar);
    fireEvent.click(botaoOrcamento);
    fireEvent.keyDown(window, { key: 'F2' });

    const chamadasEnvioDuranteRecarga = apiClientMock.mock.calls.filter(
      ([path]) => path === '/orders' || path === '/orcamentos',
    );
    expect(chamadasEnvioDuranteRecarga).toHaveLength(0);

    // Conclui recarga de /gateway/sessao com o cliente novo (codparc 202)
    resolverSegundaCarga(sessao2);

    await waitFor(() => {
      expect(screen.queryByText('Atualizando dados do atendimento…')).toBeNull();
      expect(botaoEnviar.disabled).toBe(false);
      expect(botaoOrcamento.disabled).toBe(false);
    });
    await screen.findByText(/Rua Cliente 202/);

    // Após a recarga, Enviar usa o codparc novo (202)
    fireEvent.click(botaoEnviar);

    await waitFor(() => {
      const chamadaOrders = apiClientMock.mock.calls.find(
        ([path, init]) => path === '/orders' && (init as { method?: string } | undefined)?.method === 'POST',
      );
      expect(chamadaOrders).toBeDefined();
      expect((chamadaOrders?.[1] as { body?: { codparc?: number } }).body?.codparc).toBe(202);
    });
  });

  it('bloqueia Orçamento durante a recarga e envia com o codparc novo após resposta de /gateway/sessao', async () => {
    cartMock = criarCartMock([criarItemPadrao()]);

    const sessao1 = criarSessaoVendedor(101, 'Oficina Alfa');
    const sessao2 = criarSessaoVendedor(202, 'Oficina Beta');

    let resolverSegundaCarga!: (valor: UsuarioSessao) => void;
    const promessaSegundaCarga = new Promise<UsuarioSessao>((resolve) => {
      resolverSegundaCarga = resolve;
    });

    configurarApiPdv([sessao1, promessaSegundaCarga]);

    const { rerender } = render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao1)}>
        <Pdv />
      </SessionProvider>,
    );

    await screen.findByText(/Rua Cliente 101/);

    const botaoOrcamento = screen.getByRole('button', { name: 'Orçamento' }) as HTMLButtonElement;
    expect(botaoOrcamento.disabled).toBe(false);

    // Dispara recarga da sessão
    rerender(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao2)}>
        <Pdv />
      </SessionProvider>,
    );

    expect(await screen.findByText('Atualizando dados do atendimento…')).toBeTruthy();
    expect(botaoOrcamento.disabled).toBe(true);

    fireEvent.click(botaoOrcamento);
    const chamadasOrcamentoDuranteRecarga = apiClientMock.mock.calls.filter(
      ([path]) => path === '/orcamentos',
    );
    expect(chamadasOrcamentoDuranteRecarga).toHaveLength(0);

    // Conclui recarga com o cliente novo (codparc 202)
    resolverSegundaCarga(sessao2);

    await waitFor(() => {
      expect(screen.queryByText('Atualizando dados do atendimento…')).toBeNull();
      expect(botaoOrcamento.disabled).toBe(false);
    });
    await screen.findByText(/Rua Cliente 202/);

    // Após a recarga, Orçamento usa o codparc novo (202)
    fireEvent.click(botaoOrcamento);

    await waitFor(() => {
      const chamadaOrcamento = apiClientMock.mock.calls.find(
        ([path, init]) => path === '/orcamentos' && (init as { method?: string } | undefined)?.method === 'POST',
      );
      expect(chamadaOrcamento).toBeDefined();
      expect((chamadaOrcamento?.[1] as { body?: { codparc?: number } }).body?.codparc).toBe(202);
    });
  });
});
