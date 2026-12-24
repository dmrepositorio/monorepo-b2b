// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Produto, ProdutoDetalhe } from '@/lib/api/types';
import { SessionProvider } from '@/features/auth/session-provider';
import ProdutoPage from './page';

const carregarProdutoMock = vi.fn();
const carregarRelacionadosMock = vi.fn();

vi.mock('@/features/auth/session', () => ({ getSession: vi.fn(async () => null) }));
vi.mock('@/features/auth/exigir-catalogo', () => ({ exigirCatalogo: vi.fn() }));
vi.mock('./carregar', () => ({
  carregarProduto: (...args: unknown[]) => carregarProdutoMock(...args),
  carregarRelacionados: (...args: unknown[]) => carregarRelacionadosMock(...args),
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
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

vi.mock('@/features/cart/use-adicionar', () => ({
  useAdicionarAoCarrinho: () => ({
    logado: false,
    adicionar: vi.fn(),
    definir: vi.fn(),
    adicionado: false,
  }),
}));

vi.mock('@/features/cart/cart-provider', () => ({
  useCart: () => ({
    qtyOf: () => 0,
    itens: [],
  }),
}));

vi.mock('@/components/product/ProductImage', () => ({
  ProductImage: ({ alt }: { alt: string }) =>
    React.createElement('div', { 'aria-label': alt }),
}));

vi.mock('@/components/product/AdicionarAoPedido', () => ({
  AdicionarAoPedido: () =>
    React.createElement('button', { type: 'button' }, 'Adicionar'),
}));

describe('ProdutoPage — deslogado sem campos de saldo da API pública', () => {
  afterEach(() => {
    cleanup();
    carregarProdutoMock.mockReset();
    carregarRelacionadosMock.mockReset();
  });

  it('renderiza sem exceção e sem número de saldo quando disponivel, unidades[].disponivel e estoque_por_local estão ausentes', async () => {
    const produtoPublico: ProdutoDetalhe = {
      codprod: 16114,
      descrprod: 'DISCO DE FREIO VENTILADO',
      referencia: 'HF01',
      marca: 'HIPPER FREIOS',
      unidade: 'PC',
      agrupamento_minimo: 2,
      imagem: null,
      imagens: [],
      grupo: { codigo: 10, descricao: 'Freios' },
      caracteristicas: null,
      complemento: 'Dianteiro',
      ncm: '87083090',
      unidades: [
        {
          codvol: 'PC',
          descricao: 'Peça',
          fator: 1,
          multiplicador: 1,
          passo: 2,
          padrao: true,
        },
        {
          codvol: 'CX',
          descricao: 'Caixa',
          fator: 10,
          multiplicador: 10,
          passo: 1,
          padrao: false,
        },
      ],
    };

    const similarPublico: Produto = {
      codprod: 16115,
      descrprod: 'DISCO SIMILAR PUBLICO',
      referencia: 'HF02',
      marca: 'FREMAX',
      unidade: 'PC',
      agrupamento_minimo: 2,
      imagem: null,
    };

    expect(produtoPublico).not.toHaveProperty('disponivel');
    expect(produtoPublico).not.toHaveProperty('estoque_por_local');
    expect(produtoPublico.unidades?.[0]).not.toHaveProperty('disponivel');
    expect(produtoPublico.unidades?.[1]).not.toHaveProperty('disponivel');

    carregarProdutoMock.mockResolvedValueOnce({
      produto: produtoPublico,
      sessao: null,
    });
    carregarRelacionadosMock.mockResolvedValueOnce([similarPublico]);

    const ui = await ProdutoPage({
      params: Promise.resolve({ codprod: '16114' }),
    });

    render(<SessionProvider initialSessao={null}>{ui}</SessionProvider>);

    expect(
      screen.getByRole('heading', { name: 'DISCO DE FREIO VENTILADO' }),
    ).toBeTruthy();
    expect(screen.getAllByText('Estoque sob consulta').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText('Sem estoque')).toBeNull();
    expect(screen.queryByText('Indisponível')).toBeNull();
    expect(screen.queryByText(/\b0\s*(PC|CX|un)\b/i)).toBeNull();

    // Trocar de unidade no seletor também não quebra nem inventa saldo numérico.
    fireEvent.click(screen.getByRole('radio', { name: /CX c\/ 10 PC/i }));
    expect(screen.getAllByText('Estoque sob consulta').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/\b0\s*CX\b/i)).toBeNull();
  });
});
