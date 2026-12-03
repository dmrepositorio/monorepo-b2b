// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Produto } from '@/lib/api/types';
import { Resultados } from './resultados';
import { ordenarProdutos } from './ordenar';
import type { FiltrosBusca } from './query';

const apiClientMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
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

vi.mock('motion/react', () => ({
  motion: {
    div: ({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) =>
      React.createElement('div', rest, children),
    li: ({ children, ...rest }: React.HTMLAttributes<HTMLLIElement>) =>
      React.createElement('li', rest, children),
  },
}));

vi.mock('@/lib/api/client', () => ({
  apiClient: (...args: unknown[]) => apiClientMock(...args),
}));

vi.mock('@/components/product/ProductRow', () => ({
  ProductRow: ({ produto }: { produto: Produto }) =>
    React.createElement(
      'div',
      { 'data-testid': `row-${produto.codprod}` },
      `${produto.descrprod}::${
        typeof produto.disponivel === 'number'
          ? `Estoque ${produto.disponivel}`
          : 'Estoque sob consulta'
      }`,
    ),
}));

vi.mock('@/components/product/ProductCard', () => ({
  ProductCard: ({ produto }: { produto: Produto }) =>
    React.createElement('div', null, produto.descrprod),
}));

const filtrosBase: FiltrosBusca = {
  q: '',
  marca: '',
  grupo: '',
  placa: '',
  ordem: 'relevancia',
  montadora: '',
  veiculo: '',
  soEstoque: false,
  precoMin: '',
  precoMax: '',
};

function makeProduto(overrides: Partial<Produto>): Produto {
  return {
    codprod: 100,
    descrprod: 'PASTILHA DE FREIO',
    referencia: 'PF-100',
    marca: 'COBREQ',
    unidade: 'PC',
    agrupamento_minimo: null,
    imagem: null,
    ...overrides,
  };
}

describe('Resultados — filtro soEstoque e ordenação com saldo ausente', () => {
  afterEach(() => {
    cleanup();
    apiClientMock.mockReset();
  });

  it('mantém item sem disponivel no filtro soEstoque e remove item com disponivel 0 ou negativo', () => {
    const iniciais: Produto[] = [
      makeProduto({ codprod: 1, descrprod: 'PRODUTO SEM SALDO PUBLICO' }),
      makeProduto({ codprod: 2, descrprod: 'PRODUTO COM SALDO', disponivel: 5 }),
      makeProduto({ codprod: 3, descrprod: 'PRODUTO ZERADO', disponivel: 0 }),
      makeProduto({ codprod: 4, descrprod: 'PRODUTO NEGATIVO', disponivel: -2 }),
    ];

    render(
      <Resultados
        iniciais={iniciais}
        proximoInicial={null}
        caminhoBase="/public/products?limit=40"
        filtros={{ ...filtrosBase, soEstoque: true }}
        erro={null}
        aviso={null}
        titulo="Pesquisa"
        logado={true}
        filtrosRecolhidos={false}
        onMostrarFiltros={vi.fn()}
      />,
    );

    expect(screen.getByTestId('row-1').textContent).toContain(
      'Estoque sob consulta',
    );
    expect(screen.getByTestId('row-2').textContent).toContain('Estoque 5');
    expect(screen.queryByTestId('row-3')).toBeNull();
    expect(screen.queryByTestId('row-4')).toBeNull();
  });

  it('ao carregar mais logado em /public/products não injeta disponivel 0 falso nos novos itens', async () => {
    apiClientMock.mockResolvedValueOnce({
      proximo: null,
      produtos: [
        makeProduto({ codprod: 20, descrprod: 'PAGINA DOIS SEM SALDO' }),
        makeProduto({ codprod: 21, descrprod: 'PAGINA DOIS ZERADO', disponivel: 0 }),
      ],
    });

    render(
      <Resultados
        iniciais={[makeProduto({ codprod: 10, descrprod: 'PAGINA UM SEM SALDO' })]}
        proximoInicial={10}
        caminhoBase="/public/products?limit=40"
        filtros={{ ...filtrosBase, soEstoque: true }}
        erro={null}
        aviso={null}
        titulo="Pesquisa"
        logado={true}
        filtrosRecolhidos={false}
        onMostrarFiltros={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));

    const row20 = await screen.findByTestId('row-20');
    expect(row20.textContent).toContain('Estoque sob consulta');
    expect(screen.queryByTestId('row-21')).toBeNull();
  });

  it('ordena por "mais estoque" sem quebrar quando itens vêm sem disponivel', () => {
    const lista: Produto[] = [
      makeProduto({ codprod: 1, descrprod: 'SEM CAMPO' }),
      makeProduto({ codprod: 2, descrprod: 'COM DEZ', disponivel: 10 }),
      makeProduto({ codprod: 3, descrprod: 'COM ZERO', disponivel: 0 }),
      makeProduto({ codprod: 4, descrprod: 'COM TRES', disponivel: 3 }),
    ];

    const ordenado = ordenarProdutos(lista, 'estoque_desc', true);

    expect(ordenado.map((p) => p.codprod).slice(0, 2)).toEqual([2, 4]);
    expect(ordenado).toHaveLength(4);
  });
});
