// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Produto, UsuarioSessao } from '@/lib/api/types';
import { SessionProvider } from '@/features/auth/session-provider';
import { projetarSessaoPublica } from '@/features/auth/session-publica';
import { SimilaresStrip } from './Similares';

const apiClientMock = vi.fn();

vi.mock('@/lib/api/client', () => ({
  apiClient: (...args: unknown[]) => apiClientMock(...args),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => React.createElement('a', { href, ...rest }, children),
}));

vi.mock('./ProductImage', () => ({
  ProductImage: ({ alt }: { alt: string }) =>
    React.createElement('div', {
      'data-testid': 'product-image',
      'aria-label': alt,
    }),
}));

vi.mock('./AdicionarAoPedido', () => ({
  AdicionarAoPedido: () =>
    React.createElement('button', { type: 'button' }, 'Add'),
}));

const sessaoExemplo: UsuarioSessao = {
  nomeusu: 'CLIENTE',
  nomeusucplt: 'Cliente PJ',
  email: 'cliente@exemplo.com',
  codvend: 1,
  empresa: {
    codemp: 1,
    cgc: '00000000000100',
    nomefantasia: 'Matriz',
    razaosocial: 'Social Distribuidora',
  },
  customer: {
    codparc: 123,
    nomeparc: 'Oficina',
    razaosocial: 'Oficina LTDA',
    cgc_cpf: '11111111000111',
    email: null,
    telefone: null,
    codvend: 1,
    codtab: 0,
  },
};

function makeProduto(overrides: Partial<Produto> = {}): Produto {
  return {
    codprod: 100,
    descrprod: 'PASTILHA DE FREIO',
    referencia: 'PF-100',
    marca: 'COBREQ',
    unidade: 'JG',
    disponivel: 15,
    agrupamento_minimo: null,
    imagem: null,
    preco: 89.5,
    preco_original: null,
    ...overrides,
  };
}

describe('SimilaresStrip — exibição de estoque', () => {
  afterEach(() => {
    cleanup();
    apiClientMock.mockReset();
  });

  it('mostra estoque, indisponível e omite sem erro quando disponivel está ausente (usuário logado, sem chamadas N+1)', () => {
    const iniciais: Produto[] = [
      makeProduto({
        codprod: 101,
        descrprod: 'COM ESTOQUE',
        disponivel: 18,
        unidade: 'PC',
      }),
      makeProduto({
        codprod: 102,
        descrprod: 'SEM ESTOQUE',
        disponivel: 0,
        unidade: 'PC',
      }),
      makeProduto({
        codprod: 103,
        descrprod: 'ESTOQUE AUSENTE',
        disponivel: undefined,
        unidade: 'PC',
      }),
    ];

    render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessaoExemplo)}>
        <SimilaresStrip codprod={99} iniciais={iniciais} />
      </SessionProvider>,
    );

    expect(screen.getByText('Estoque: 18 PC')).toBeTruthy();
    expect(screen.getByText('Indisponível')).toBeTruthy();
    expect(screen.getByText('ESTOQUE AUSENTE')).toBeTruthy();
    // O card com `disponivel` ausente não vira "Indisponível" nem "0" falso.
    expect(screen.getAllByText('Indisponível')).toHaveLength(1);
    expect(screen.queryByText(/Estoque:\s*0/)).toBeNull();
    // Usa os dados já carregados sem buscar detalhe por similar.
    expect(apiClientMock).not.toHaveBeenCalled();
  });

  it('não exibe saldo numérico para usuário deslogado ("Estoque sob consulta")', () => {
    const iniciais: Produto[] = [
      makeProduto({
        codprod: 201,
        descrprod: 'SIMILAR PUBLICO',
        disponivel: 30,
        unidade: 'UN',
      }),
    ];

    render(
      <SessionProvider initialSessao={null}>
        <SimilaresStrip codprod={99} iniciais={iniciais} />
      </SessionProvider>,
    );

    expect(screen.getByText('Entrar para ver preço')).toBeTruthy();
    expect(screen.getByText('Estoque sob consulta')).toBeTruthy();
    expect(screen.queryByText(/30/)).toBeNull();
    expect(screen.queryByText('Indisponível')).toBeNull();
    expect(apiClientMock).not.toHaveBeenCalled();
  });

  it('renderiza resposta pública sem disponivel quando deslogado e mostra "Estoque sob consulta"', async () => {
    const semIniciais: Produto[] = [];
    const similarPublicoSemSaldo: Produto = {
      codprod: 205,
      descrprod: 'PASTILHA PUBLICA SEM SALDO',
      referencia: 'PP-205',
      marca: 'COBREQ',
      unidade: 'JG',
      agrupamento_minimo: 1,
      imagem: null,
      unidades: [
        {
          codvol: 'JG',
          descricao: 'Jogo',
          fator: 1,
          multiplicador: 1,
          passo: 1,
          padrao: true,
        },
      ],
    };
    apiClientMock.mockResolvedValueOnce({ produtos: [similarPublicoSemSaldo] });

    render(
      <SessionProvider initialSessao={null}>
        <SimilaresStrip codprod={99} iniciais={semIniciais} />
      </SessionProvider>,
    );

    expect(await screen.findByText('PASTILHA PUBLICA SEM SALDO')).toBeTruthy();
    expect(screen.getByText('Entrar para ver preço')).toBeTruthy();
    expect(screen.getByText('Estoque sob consulta')).toBeTruthy();
    expect(screen.queryByText('Indisponível')).toBeNull();
    expect(screen.queryByText(/Estoque:\s*\d/)).toBeNull();
    expect(apiClientMock).toHaveBeenCalledTimes(1);
    expect(apiClientMock).toHaveBeenCalledWith('/public/products/99/similares');
  });

  it('exibe estoque igualmente para vendedor logado (mesma regra da página do produto)', () => {
    const sessaoVendedor: UsuarioSessao = {
      ...sessaoExemplo,
      perfil_acesso: 'vendedor',
      customer: null,
    };
    const iniciais: Produto[] = [
      makeProduto({
        codprod: 301,
        descrprod: 'VELA IGNICAO',
        disponivel: 2500,
        unidade: 'UN',
      }),
      makeProduto({
        codprod: 302,
        descrprod: 'CABO VELA',
        disponivel: -1,
        unidade: 'JG',
      }),
    ];

    render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessaoVendedor)}>
        <SimilaresStrip codprod={99} iniciais={iniciais} />
      </SessionProvider>,
    );

    expect(
      screen.getByText(`Estoque: ${(2500).toLocaleString('pt-BR')} UN`),
    ).toBeTruthy();
    expect(screen.getByText('Indisponível')).toBeTruthy();
    expect(apiClientMock).not.toHaveBeenCalled();
  });

  it('exibe erro na tela (sem virar lista vazia) quando /gateway/sessao falha no cliente', async () => {
    const semIniciais: Produto[] = [];
    apiClientMock.mockRejectedValueOnce(new Error('Falha de rede'));

    render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessaoExemplo)}>
        <SimilaresStrip codprod={99} iniciais={semIniciais} />
      </SessionProvider>,
    );

    expect(await screen.findByText('Falha de rede')).toBeTruthy();
    expect(screen.queryByText('Nenhum similar neste grupo.')).toBeNull();
    expect(apiClientMock).toHaveBeenCalledTimes(1);
    expect(apiClientMock).toHaveBeenCalledWith('/gateway/sessao');
  });

  it('exibe erro na tela (sem virar lista vazia) quando sessão ok e a rota de similares falha', async () => {
    const semIniciais: Produto[] = [];
    apiClientMock
      .mockResolvedValueOnce(sessaoExemplo)
      .mockRejectedValueOnce(new Error('Erro ao carregar similares'));

    render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessaoExemplo)}>
        <SimilaresStrip codprod={99} iniciais={semIniciais} />
      </SessionProvider>,
    );

    expect(await screen.findByText('Erro ao carregar similares')).toBeTruthy();
    expect(screen.queryByText('Nenhum similar neste grupo.')).toBeNull();
    expect(apiClientMock).toHaveBeenCalledTimes(2);
    expect(apiClientMock).toHaveBeenNthCalledWith(1, '/gateway/sessao');
    expect(apiClientMock).toHaveBeenNthCalledWith(
      2,
      '/products/99/similares?codemp=1&codparc=123',
    );
  });
});
