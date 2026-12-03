// @vitest-environment jsdom
import React, { useEffect, useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  CidadesUf,
  ClienteSessao,
  EnderecoCep,
  EnderecoEntrega,
  Negociacao,
  OrcamentoDetalhe,
  Pedido,
  Produto,
  UsuarioSessao,
} from '@/lib/api/types';
import type { CartItem } from '@/features/cart/cart-provider';
import { SessionProvider } from '@/features/auth/session-provider';
import { projetarSessaoPublica } from '@/features/auth/session-publica';
import { Pdv } from './pdv';

const apiClientMock = vi.fn();
const routerRefreshMock = vi.fn();
const atenderClienteMock = vi.fn();
const pararAtendimentoMock = vi.fn();

vi.mock('@/lib/api/client', () => ({
  apiClient: (...args: unknown[]) => apiClientMock(...args),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: routerRefreshMock,
    replace: vi.fn(),
  }),
}));

vi.mock('@/features/auth/actions', () => ({
  atenderCliente: (...args: unknown[]) => atenderClienteMock(...args),
  pararAtendimento: (...args: unknown[]) => pararAtendimentoMock(...args),
}));

type CartMock = {
  uuid: string;
  revisao: number;
  clear: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  setQty: ReturnType<typeof vi.fn>;
  setUnidade: ReturnType<typeof vi.fn>;
  setPreco: ReturnType<typeof vi.fn>;
  trocarCliente: ReturnType<typeof vi.fn>;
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
    trocarCliente: vi.fn(),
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

vi.mock('./cliente', async (importOriginal) => {
  const original = await importOriginal<typeof import('./cliente')>();
  const ClienteReal = original.ClientePdv;
  return {
    ...original,
    ClientePdv: (props: React.ComponentProps<typeof ClienteReal>) => {
      useEffect(() => {
        montagensCliente += 1;
      }, []);
      return <ClienteReal {...props} />;
    },
  };
});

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

function criarCliente(codparc: number, nomeparc: string): ClienteSessao {
  return {
    codparc,
    nomeparc,
    razaosocial: nomeparc,
    cgc_cpf: '12345678000199',
    email: null,
    telefone: null,
    codvend: 77,
    codtab: 1,
  };
}

const clienteAlfa = criarCliente(101, 'Oficina Alfa');
const clienteBeta = criarCliente(202, 'Oficina Beta');

function criarSessaoVendedor(codparc: number | null, nomeparc = ''): UsuarioSessao {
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
    customer: codparc != null ? criarCliente(codparc, nomeparc) : null,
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

function criarDeferred<T>() {
  let resolve!: (valor: T) => void;
  let reject!: (erro: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function configurarApiPdv(
  sessoes: Array<UsuarioSessao | Promise<UsuarioSessao>>,
  opcoes?: {
    carteira?: ClienteSessao[];
    produtoPromise?: Promise<Produto>;
  },
) {
  let idxSessao = 0;
  let ultimoCodparcPedido = 101;
  const carteira = opcoes?.carteira ?? [clienteAlfa, clienteBeta];

  apiClientMock.mockImplementation((path: string, init?: { method?: string; body?: Record<string, unknown> }) => {
    if (path === '/gateway/sessao') {
      const resposta = sessoes[idxSessao];
      idxSessao += 1;
      return Promise.resolve(resposta);
    }
    if (path.startsWith('/negotiations')) {
      return Promise.resolve(negociacoesPadrao);
    }
    if (path.startsWith('/customers/seller/') || path.startsWith('/customers?search=')) {
      return Promise.resolve(carteira);
    }
    if (path.startsWith('/products/')) {
      if (opcoes?.produtoPromise) return opcoes.produtoPromise;
      const produto: Produto = {
        codprod: 5001,
        descrprod: 'Filtro de óleo',
        referencia: 'FO-5001',
        marca: 'Marca Teste',
        unidade: 'UN',
        imagem: null,
        preco: 48,
        disponivel: 10,
        agrupamento_minimo: 1,
      };
      return Promise.resolve(produto);
    }
    if (path.startsWith('/customers/cep/')) {
      const cepResp: EnderecoCep = {
        cep: '74000000',
        logradouro: 'Av. Goiás',
        bairro: 'Centro',
        cidade: 'Goiânia',
        uf: 'GO',
      };
      return Promise.resolve(cepResp);
    }
    const matchEndereco = path.match(/^\/customers\/(\d+)\/enderecos$/);
    if (matchEndereco && init?.method === 'POST') {
      const codparc = Number(matchEndereco[1]);
      const novo: EnderecoEntrega = {
        codcontato: 55,
        descricao: `Filial ${codparc}`,
        cep: String(init.body?.cep ?? '74000000'),
        logradouro: 'Av. Goiás',
        numero: String(init.body?.numero ?? '123'),
        complemento: null,
        bairro: 'Centro',
        codcid: Number(init.body?.codcid ?? 1),
        cidade: 'Goiânia',
        uf: 'GO',
      };
      return Promise.resolve(novo);
    }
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
      ultimoCodparcPedido = codparc;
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
        codparc: ultimoCodparcPedido,
        nomeparc: `Cliente ${ultimoCodparcPedido}`,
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

function chamadasMutacao() {
  return apiClientMock.mock.calls.filter(([path, init]) => {
    const method = (init as { method?: string } | undefined)?.method;
    if (method !== 'POST') return false;
    return (
      path === '/orders' ||
      path === '/orcamentos' ||
      /^\/customers\/\d+\/enderecos$/.test(String(path))
    );
  });
}

async function abrirEPreencherFormEndereco() {
  fireEvent.click(screen.getByRole('button', { name: 'Cadastrar endereço' }));
  const inputCep = await screen.findByLabelText('CEP');
  const inputNumero = screen.getByLabelText('Número');
  fireEvent.change(inputCep, { target: { value: '74000000' } });
  fireEvent.change(inputNumero, { target: { value: '123' } });
  await screen.findByText(/Av\. Goiás/);
  return screen.getByRole('button', { name: 'Salvar endereço' }) as HTMLButtonElement;
}

async function escolherClienteNoCombo(nomeAtual: string, nomeNovo: string) {
  const inputCliente = screen.getByDisplayValue(nomeAtual);
  fireEvent.focus(inputCliente);
  const opcao = await screen.findByText(nomeNovo);
  fireEvent.click(opcao);
}

describe('Pdv — recarga da sessão sem desmontar filhos (B2B-22) e bloqueio completo durante troca de cliente (B2B-28)', () => {
  afterEach(() => {
    cleanup();
    apiClientMock.mockReset();
    routerRefreshMock.mockReset();
    atenderClienteMock.mockReset();
    pararAtendimentoMock.mockReset();
    vi.restoreAllMocks();
    cartMock = criarCartMock();
    montagensCliente = 0;
    montagensProdutos = 0;
    montagensPedido = 0;
  });

  it('mostra carregando apenas na 1ª carga e mantém ClientePdv, ProdutosPdv e PedidoPdv montados na recarga', async () => {
    const sessao1 = criarSessaoVendedor(101, 'Oficina Alfa');
    const sessao2 = criarSessaoVendedor(202, 'Oficina Beta');
    const segundaCarga = criarDeferred<UsuarioSessao>();

    configurarApiPdv([sessao1, segundaCarga.promise]);

    const { rerender } = render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao1)}>
        <Pdv />
      </SessionProvider>,
    );

    // 1ª carga (sem detalhe ainda): mostra carregamento inicial
    expect(screen.getByText('Carregando dados do atendimento…')).toBeTruthy();
    expect(screen.queryByDisplayValue('Oficina Alfa')).toBeNull();

    // Após 1ª carga: os três componentes montam uma única vez
    await waitFor(() => {
      expect(screen.getByDisplayValue('Oficina Alfa')).toBeTruthy();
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
    expect(screen.getByDisplayValue('Oficina Alfa')).toBeTruthy();
    expect((screen.getByLabelText('Busca PDV') as HTMLInputElement).value).toBe('filtro de óleo');
    expect((screen.getByLabelText('Observação do pedido (opcional)') as HTMLTextAreaElement).value).toBe(
      'entregar pela manhã',
    );
    expect(montagensCliente).toBe(1);
    expect(montagensProdutos).toBe(1);
    expect(montagensPedido).toBe(1);

    // Ao finalizar a recarga: atualiza o cliente mantendo os três montados (zero remontagens)
    segundaCarga.resolve(sessao2);

    await waitFor(() => {
      expect(screen.getByDisplayValue('Oficina Beta')).toBeTruthy();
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

  it('bloqueia Enviar, Orçamento, F2 e Salvar endereço desde o clique em escolher até o detalhe novo chegar, e reabilita com codparc novo', async () => {
    cartMock = criarCartMock([criarItemPadrao()]);

    const sessao1 = criarSessaoVendedor(101, 'Oficina Alfa');
    const sessao2 = criarSessaoVendedor(202, 'Oficina Beta');

    const atenderDeferred = criarDeferred<{ ok: true } | { ok: false; motivo: string }>();
    const produtoDeferred = criarDeferred<Produto>();
    const segundaCarga = criarDeferred<UsuarioSessao>();

    atenderClienteMock.mockReturnValueOnce(atenderDeferred.promise);
    configurarApiPdv([sessao1, segundaCarga.promise], {
      produtoPromise: produtoDeferred.promise,
    });

    const { rerender } = render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao1)}>
        <Pdv />
      </SessionProvider>,
    );

    await screen.findByText(/Rua Cliente 101/);

    // Seleciona forma de pagamento para o pedido ficar pronto
    const inputPagamento = screen.getByPlaceholderText('Forma de pagamento (nome ou código)');
    fireEvent.focus(inputPagamento);
    fireEvent.click(await screen.findByText('À vista'));

    // Abre e preenche o formulário de novo endereço antes da troca
    const botaoSalvarEndereco = await abrirEPreencherFormEndereco();
    const formEndereco = botaoSalvarEndereco.closest('form') as HTMLFormElement;
    const botaoEnviar = screen.getByRole('button', { name: 'Finalizar pedido (F2)' }) as HTMLButtonElement;
    const botaoOrcamento = screen.getByRole('button', { name: 'Orçamento' }) as HTMLButtonElement;

    expect(botaoEnviar.disabled).toBe(false);
    expect(botaoOrcamento.disabled).toBe(false);
    expect(botaoSalvarEndereco.disabled).toBe(false);

    // 1) Clique para trocar cliente (atenderCliente ainda pendente)
    await escolherClienteNoCombo('Oficina Alfa', 'Oficina Beta');

    await waitFor(() => {
      expect(atenderClienteMock).toHaveBeenCalledWith(202);
      expect(screen.getByText('Atualizando dados do atendimento…')).toBeTruthy();
      expect(botaoEnviar.disabled).toBe(true);
      expect(botaoOrcamento.disabled).toBe(true);
      expect(botaoSalvarEndereco.disabled).toBe(true);
    });

    fireEvent.click(botaoEnviar);
    fireEvent.click(botaoOrcamento);
    fireEvent.keyDown(window, { key: 'F2' });
    fireEvent.click(botaoSalvarEndereco);
    fireEvent.submit(formEndereco);
    expect(chamadasMutacao()).toHaveLength(0);

    // 2) atenderCliente resolveu, mas levarCarrinhoPara (/products) ainda está em andamento
    atenderDeferred.resolve({ ok: true });

    await waitFor(() => {
      expect(
        apiClientMock.mock.calls.some(([path]) => String(path).startsWith('/products/5001?')),
      ).toBe(true);
    });
    expect(botaoEnviar.disabled).toBe(true);
    expect(botaoOrcamento.disabled).toBe(true);
    expect(botaoSalvarEndereco.disabled).toBe(true);

    fireEvent.click(botaoEnviar);
    fireEvent.click(botaoOrcamento);
    fireEvent.keyDown(window, { key: 'F2' });
    fireEvent.submit(formEndereco);
    expect(chamadasMutacao()).toHaveLength(0);

    // 3) levarCarrinhoPara resolveu e router.refresh() foi chamado,
    //    MAS o novo initialSessao ainda NÃO chegou (janela do round-trip do refresh)
    produtoDeferred.resolve({
      codprod: 5001,
      descrprod: 'Filtro de óleo',
      referencia: 'FO-5001',
      marca: 'Marca Teste',
      unidade: 'UN',
      imagem: null,
      preco: 48,
      disponivel: 10,
      agrupamento_minimo: 1,
    });

    await waitFor(() => {
      expect(routerRefreshMock).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('Atualizando dados do atendimento…')).toBeTruthy();
    expect(botaoEnviar.disabled).toBe(true);
    expect(botaoOrcamento.disabled).toBe(true);
    expect(botaoSalvarEndereco.disabled).toBe(true);

    fireEvent.click(botaoEnviar);
    fireEvent.click(botaoOrcamento);
    fireEvent.keyDown(window, { key: 'F2' });
    fireEvent.click(botaoSalvarEndereco);
    fireEvent.submit(formEndereco);
    expect(chamadasMutacao()).toHaveLength(0);

    // 4) Novo initialSessao chega do servidor, /gateway/sessao ainda em andamento
    rerender(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao2)}>
        <Pdv />
      </SessionProvider>,
    );

    expect(screen.getByText('Atualizando dados do atendimento…')).toBeTruthy();
    expect(botaoEnviar.disabled).toBe(true);
    expect(botaoOrcamento.disabled).toBe(true);
    expect(botaoSalvarEndereco.disabled).toBe(true);

    fireEvent.click(botaoEnviar);
    fireEvent.click(botaoOrcamento);
    fireEvent.keyDown(window, { key: 'F2' });
    fireEvent.submit(formEndereco);
    expect(chamadasMutacao()).toHaveLength(0);

    // 5) /gateway/sessao devolve detalhe do novo cliente (codparc 202)
    segundaCarga.resolve(sessao2);

    await waitFor(() => {
      expect(screen.queryByText('Atualizando dados do atendimento…')).toBeNull();
      expect(botaoEnviar.disabled).toBe(false);
      expect(botaoOrcamento.disabled).toBe(false);
    });
    await screen.findByText(/Rua Cliente 202/);

    // Salvar endereço agora vai para o codparc novo (202)
    const botaoSalvarNovo = await abrirEPreencherFormEndereco();
    expect(botaoSalvarNovo.disabled).toBe(false);
    fireEvent.click(botaoSalvarNovo);

    await waitFor(() => {
      const chamadaEndereco = apiClientMock.mock.calls.find(
        ([path, init]) =>
          path === '/customers/202/enderecos' &&
          (init as { method?: string } | undefined)?.method === 'POST',
      );
      expect(chamadaEndereco).toBeDefined();
    });

    // Volta para o endereço de cadastro (sem exigir transportadora) para finalizar pedido
    fireEvent.click(screen.getByText('Cadastro 202'));

    // Orçamento vai com codparc novo (202)
    fireEvent.click(botaoOrcamento);
    await waitFor(() => {
      const chamadaOrcamento = apiClientMock.mock.calls.find(
        ([path, init]) =>
          path === '/orcamentos' && (init as { method?: string } | undefined)?.method === 'POST',
      );
      expect(chamadaOrcamento).toBeDefined();
      expect((chamadaOrcamento?.[1] as { body?: { codparc?: number } }).body?.codparc).toBe(202);
    });

    // Fecha modal do orçamento para enviar o pedido
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar no pedido' }));

    // F2 / Enviar vai com codparc novo (202)
    fireEvent.keyDown(window, { key: 'F2' });
    await waitFor(() => {
      const chamadaOrders = apiClientMock.mock.calls.find(
        ([path, init]) =>
          path === '/orders' && (init as { method?: string } | undefined)?.method === 'POST',
      );
      expect(chamadaOrders).toBeDefined();
      expect((chamadaOrders?.[1] as { body?: { codparc?: number } }).body?.codparc).toBe(202);
    });

    // Nenhuma mutação jamais saiu para o codparc antigo (101)
    const mutacoesAntigas = chamadasMutacao().filter(([path, init]) => {
      if (path === '/customers/101/enderecos') return true;
      return (init as { body?: { codparc?: number } } | undefined)?.body?.codparc === 101;
    });
    expect(mutacoesAntigas).toHaveLength(0);
  });

  it('bloqueia Enviar, Orçamento, F2 e Salvar endereço durante limpar cliente até o novo initialSessao e detalhe chegarem', async () => {
    cartMock = criarCartMock([criarItemPadrao()]);
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    const sessao1 = criarSessaoVendedor(101, 'Oficina Alfa');
    const sessaoSemCliente = criarSessaoVendedor(null);
    const pararDeferred = criarDeferred<void>();
    const segundaCarga = criarDeferred<UsuarioSessao>();

    pararAtendimentoMock.mockReturnValueOnce(pararDeferred.promise);
    configurarApiPdv([sessao1, segundaCarga.promise]);

    const { rerender } = render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao1)}>
        <Pdv />
      </SessionProvider>,
    );

    await screen.findByText(/Rua Cliente 101/);
    const botaoSalvarEndereco = await abrirEPreencherFormEndereco();
    const formEndereco = botaoSalvarEndereco.closest('form') as HTMLFormElement;
    const botaoEnviar = screen.getByRole('button', { name: 'Finalizar pedido (F2)' }) as HTMLButtonElement;
    const botaoOrcamento = screen.getByRole('button', { name: 'Orçamento' }) as HTMLButtonElement;

    // Clica no botão Limpar do ClientePdv
    const secaoCliente = screen.getByText('CLIENTE').closest('section') as HTMLElement;
    fireEvent.click(within(secaoCliente).getByRole('button', { name: 'Limpar' }));

    // 1) Durante pararAtendimento pendente
    await waitFor(() => {
      expect(pararAtendimentoMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Atualizando dados do atendimento…')).toBeTruthy();
      expect(botaoEnviar.disabled).toBe(true);
      expect(botaoOrcamento.disabled).toBe(true);
      expect(botaoSalvarEndereco.disabled).toBe(true);
    });

    fireEvent.click(botaoEnviar);
    fireEvent.click(botaoOrcamento);
    fireEvent.keyDown(window, { key: 'F2' });
    fireEvent.submit(formEndereco);
    expect(chamadasMutacao()).toHaveLength(0);

    // 2) pararAtendimento resolveu e router.refresh() foi chamado, ANTES do novo initialSessao
    pararDeferred.resolve(undefined);

    await waitFor(() => {
      expect(routerRefreshMock).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('Atualizando dados do atendimento…')).toBeTruthy();
    expect(botaoEnviar.disabled).toBe(true);
    expect(botaoOrcamento.disabled).toBe(true);
    expect(botaoSalvarEndereco.disabled).toBe(true);

    fireEvent.click(botaoEnviar);
    fireEvent.click(botaoOrcamento);
    fireEvent.keyDown(window, { key: 'F2' });
    fireEvent.submit(formEndereco);
    expect(chamadasMutacao()).toHaveLength(0);

    // 3) Novo initialSessao sem cliente chega e /gateway/sessao conclui
    rerender(
      <SessionProvider initialSessao={projetarSessaoPublica(sessaoSemCliente)}>
        <Pdv />
      </SessionProvider>,
    );
    segundaCarga.resolve(sessaoSemCliente);

    await waitFor(() => {
      expect(screen.queryByText('Atualizando dados do atendimento…')).toBeNull();
      expect(screen.getByText('Escolha o cliente para definir a entrega.')).toBeTruthy();
      expect(botaoEnviar.disabled).toBe(false);
      expect(botaoOrcamento.disabled).toBe(false);
    });
  });

  it('bloqueia Enviar, Orçamento, F2 e Salvar endereço no fluxo "Outro cliente" até o novo detalhe chegar', async () => {
    cartMock = criarCartMock([criarItemPadrao()]);

    const sessao1 = criarSessaoVendedor(101, 'Oficina Alfa');
    const sessaoSemCliente = criarSessaoVendedor(null);
    const pararDeferred = criarDeferred<void>();
    const segundaCarga = criarDeferred<UsuarioSessao>();

    pararAtendimentoMock.mockReturnValueOnce(pararDeferred.promise);
    configurarApiPdv([sessao1, segundaCarga.promise]);

    const { rerender } = render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao1)}>
        <Pdv />
      </SessionProvider>,
    );

    await screen.findByText(/Rua Cliente 101/);

    // Abre o formulário de endereço para validar também a trava de Salvar endereço após fechar modal
    const botaoSalvarEndereco = await abrirEPreencherFormEndereco();
    const formEndereco = botaoSalvarEndereco.closest('form') as HTMLFormElement;

    // Seleciona forma de pagamento e envia o pedido para abrir o modal de confirmação
    const inputPagamento = screen.getByPlaceholderText('Forma de pagamento (nome ou código)');
    fireEvent.focus(inputPagamento);
    fireEvent.click(await screen.findByText('À vista'));

    const botaoEnviar = screen.getByRole('button', { name: 'Finalizar pedido (F2)' }) as HTMLButtonElement;
    const botaoOrcamento = screen.getByRole('button', { name: 'Orçamento' }) as HTMLButtonElement;

    fireEvent.click(botaoEnviar);
    const botaoOutroCliente = (await screen.findByRole('button', {
      name: 'Outro cliente',
    })) as HTMLButtonElement;

    // Limpa contagem de mutações do 1º pedido enviado
    const mutacoesAntes = chamadasMutacao().length;
    expect(mutacoesAntes).toBe(1);

    // 1) Clique em "Outro cliente" (pararAtendimento pendente)
    fireEvent.click(botaoOutroCliente);

    await waitFor(() => {
      expect(pararAtendimentoMock).toHaveBeenCalledTimes(1);
      expect(botaoOutroCliente.disabled).toBe(true);
      expect(botaoEnviar.disabled).toBe(true);
      expect(botaoOrcamento.disabled).toBe(true);
      expect(botaoSalvarEndereco.disabled).toBe(true);
    });
    fireEvent.keyDown(window, { key: 'F2' });
    expect(chamadasMutacao()).toHaveLength(mutacoesAntes);

    // 2) pararAtendimento resolve -> modal fecha e router.refresh() é chamado, ANTES do novo initialSessao
    pararDeferred.resolve(undefined);

    await waitFor(() => {
      expect(routerRefreshMock).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('button', { name: /Outro cliente|Trocando…/ })).toBeNull();
    });

    expect(screen.getByText('Atualizando dados do atendimento…')).toBeTruthy();
    expect(botaoEnviar.disabled).toBe(true);
    expect(botaoOrcamento.disabled).toBe(true);
    expect(botaoSalvarEndereco.disabled).toBe(true);

    fireEvent.click(botaoEnviar);
    fireEvent.click(botaoOrcamento);
    fireEvent.keyDown(window, { key: 'F2' });
    fireEvent.click(botaoSalvarEndereco);
    fireEvent.submit(formEndereco);
    expect(chamadasMutacao()).toHaveLength(mutacoesAntes);

    // 3) Novo initialSessao sem cliente chega e /gateway/sessao resolve
    rerender(
      <SessionProvider initialSessao={projetarSessaoPublica(sessaoSemCliente)}>
        <Pdv />
      </SessionProvider>,
    );
    segundaCarga.resolve(sessaoSemCliente);

    await waitFor(() => {
      expect(screen.queryByText('Atualizando dados do atendimento…')).toBeNull();
      expect(screen.getByText('Escolha o cliente para definir a entrega.')).toBeTruthy();
      expect(botaoEnviar.disabled).toBe(false);
      expect(botaoOrcamento.disabled).toBe(false);
    });
  });

  it('destrava o PDV quando atenderCliente retorna erro, lança exceção ou levarCarrinhoPara falha', async () => {
    cartMock = criarCartMock([criarItemPadrao()]);

    const sessao1 = criarSessaoVendedor(101, 'Oficina Alfa');
    configurarApiPdv([sessao1]);

    render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao1)}>
        <Pdv />
      </SessionProvider>,
    );

    await screen.findByText(/Rua Cliente 101/);
    const botaoEnviar = screen.getByRole('button', { name: 'Finalizar pedido (F2)' }) as HTMLButtonElement;
    const botaoOrcamento = screen.getByRole('button', { name: 'Orçamento' }) as HTMLButtonElement;

    // Caso 1: atenderCliente retorna { ok: false, motivo }
    const atenderRecusado = criarDeferred<{ ok: true } | { ok: false; motivo: string }>();
    atenderClienteMock.mockReturnValueOnce(atenderRecusado.promise);
    await escolherClienteNoCombo('Oficina Alfa', 'Oficina Beta');

    await waitFor(() => {
      expect(botaoEnviar.disabled).toBe(true);
      expect(botaoOrcamento.disabled).toBe(true);
    });

    atenderRecusado.resolve({ ok: false, motivo: 'Cliente bloqueado na carteira' });

    await waitFor(() => {
      expect(screen.getByText('Cliente bloqueado na carteira')).toBeTruthy();
      expect(screen.queryByText('Atualizando dados do atendimento…')).toBeNull();
      expect(botaoEnviar.disabled).toBe(false);
      expect(botaoOrcamento.disabled).toBe(false);
    });

    // Caso 2: atenderCliente lança exceção (ex.: falha de rede)
    const atenderErroRede = criarDeferred<{ ok: true } | { ok: false; motivo: string }>();
    atenderClienteMock.mockReturnValueOnce(atenderErroRede.promise);
    await escolherClienteNoCombo('Oficina Alfa', 'Oficina Beta');

    await waitFor(() => {
      expect(botaoEnviar.disabled).toBe(true);
    });

    atenderErroRede.reject(new Error('Falha de rede no atendimento'));

    await waitFor(() => {
      expect(screen.getByText('Falha de rede no atendimento')).toBeTruthy();
      expect(screen.queryByText('Atualizando dados do atendimento…')).toBeNull();
      expect(botaoEnviar.disabled).toBe(false);
      expect(botaoOrcamento.disabled).toBe(false);
    });

    // Caso 3: atenderCliente ok, mas levarCarrinhoPara lança erro
    atenderClienteMock.mockResolvedValueOnce({ ok: true });
    cartMock.trocarCliente.mockImplementationOnce(() => {
      throw new Error('Falha ao recotar carrinho');
    });
    await escolherClienteNoCombo('Oficina Alfa', 'Oficina Beta');

    await waitFor(() => {
      expect(screen.getByText('Falha ao recotar carrinho')).toBeTruthy();
      expect(screen.queryByText('Atualizando dados do atendimento…')).toBeNull();
      expect(botaoEnviar.disabled).toBe(false);
      expect(botaoOrcamento.disabled).toBe(false);
    });
    expect(routerRefreshMock).not.toHaveBeenCalled();
  });
});
