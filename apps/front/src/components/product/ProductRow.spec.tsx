// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Produto } from '@/lib/api/types';
import { ProductRow } from './ProductRow';

let logadoMock = true;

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
    logado: logadoMock,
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

vi.mock('@/components/ui/Price', () => ({
  Price: ({ value }: { value: number | null | undefined }) =>
    value != null ? React.createElement('span', null, `R$ ${value}`) : null,
}));

vi.mock('./AdicionarAoPedido', () => ({
  AdicionarAoPedido: () =>
    React.createElement('button', { type: 'button' }, 'Adicionar'),
}));

vi.mock('./ProductImage', () => ({
  ProductImage: ({ alt }: { alt: string }) =>
    React.createElement('div', { 'aria-label': alt }),
}));

vi.mock('./Similares', () => ({
  SimilaresStrip: () => React.createElement('div', null, 'Similares'),
}));

function makeProduto(overrides: Partial<Produto> = {}): Produto {
  return {
    codprod: 16114,
    descrprod: 'DISCO DE FREIO',
    referencia: 'HF01',
    marca: 'HIPPER FREIOS',
    unidade: 'PC',
    agrupamento_minimo: 2,
    imagem: null,
    ...overrides,
  };
}

describe('ProductRow — exibição de saldo', () => {
  afterEach(() => {
    cleanup();
    logadoMock = true;
  });

  it('mostra "Estoque sob consulta" (muted) quando logado e disponivel está ausente', () => {
    const produto = makeProduto();
    expect(produto).not.toHaveProperty('disponivel');

    render(<ProductRow produto={produto} />);

    const linhaEstoque = screen.getByText('Estoque sob consulta');
    expect(linhaEstoque).toBeTruthy();
    expect(linhaEstoque.className).toContain('text-muted');
    expect(screen.queryByText('Sem estoque')).toBeNull();
  });

  it('mostra "Estoque sob consulta" quando logado e disponivel não é número finito', () => {
    render(<ProductRow produto={makeProduto({ disponivel: Number.NaN })} />);

    const linhaEstoque = screen.getByText('Estoque sob consulta');
    expect(linhaEstoque).toBeTruthy();
    expect(linhaEstoque.className).toContain('text-muted');
    expect(screen.queryByText('Sem estoque')).toBeNull();
  });

  it('mostra "Estoque 5 <un>" quando logado e disponivel é 5', () => {
    render(<ProductRow produto={makeProduto({ disponivel: 5, unidade: 'PC' })} />);

    const linhaEstoque = screen.getByText('Estoque 5 PC');
    expect(linhaEstoque).toBeTruthy();
    expect(linhaEstoque.className).toContain('text-success');
  });

  it('mostra "Sem estoque" quando logado e disponivel é 0', () => {
    render(<ProductRow produto={makeProduto({ disponivel: 0, unidade: 'PC' })} />);

    const linhaEstoque = screen.getByText('Sem estoque');
    expect(linhaEstoque).toBeTruthy();
    expect(linhaEstoque.className).toContain('text-muted');
  });

  it('não exibe linha de estoque quando deslogado', () => {
    logadoMock = false;
    render(<ProductRow produto={makeProduto({ disponivel: 5 })} />);

    expect(screen.queryByText(/Estoque/)).toBeNull();
    expect(screen.queryByText('Sem estoque')).toBeNull();
  });
});
