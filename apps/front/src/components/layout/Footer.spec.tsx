// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Footer } from './Footer';

const carregarPaginasRodapeMock = vi.fn();

vi.mock('@/lib/api/marca', () => ({
  carregarMarca: vi.fn(async () => ({
    logoUrl: null,
    logoRodapeUrl: null,
    nome: 'Loja',
    slogan: '',
    telefone: '0800 000 000',
    sobre: 'Sobre a loja.',
    propria: true,
  })),
}));

vi.mock('@/lib/api/paginas', () => ({
  carregarPaginasRodape: (...args: unknown[]) => carregarPaginasRodapeMock(...args),
}));

vi.mock('@/components/layout/LogoMarca', () => ({ LogoMarca: () => null }));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
    React.createElement('a', { href, ...rest }, children),
}));

vi.mock('@phosphor-icons/react/dist/ssr', () => {
  const Icone = () => null;
  return {
    Barcode: Icone,
    Clock: Icone,
    FacebookLogo: Icone,
    InstagramLogo: Icone,
    LinkedinLogo: Icone,
    LockKey: Icone,
    Phone: Icone,
    PixLogo: Icone,
    ShieldCheck: Icone,
    YoutubeLogo: Icone,
  };
});

describe('Footer — páginas no rodapé (#60)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('mostra a página marcada e não repete um endereço já fixo', async () => {
    carregarPaginasRodapeMock.mockResolvedValue([
      { slug: 'quem-somos', titulo: 'Quem somos' },
      { slug: 'privacidade', titulo: 'Privacidade (duplicada)' },
    ]);

    render(await Footer({}));

    // A página marcada vira link no rodapé, para /slug.
    const link = screen.getByRole('link', { name: 'Quem somos' });
    expect(link.getAttribute('href')).toBe('/quem-somos');

    // Entra DEPOIS dos links fixos: vem após o último fixo ("Exclusão de dados").
    const ultimoFixo = screen.getByRole('link', { name: 'Exclusão de dados' });
    expect(
      ultimoFixo.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // /privacidade já é link fixo; a página marcada com o mesmo endereço não
    // duplica — continua existindo só um link para /privacidade.
    const paraPrivacidade = screen
      .getAllByRole('link')
      .filter((a) => a.getAttribute('href') === '/privacidade');
    expect(paraPrivacidade).toHaveLength(1);
  });

  it('sem páginas marcadas, o rodapé mostra só os links fixos', async () => {
    carregarPaginasRodapeMock.mockResolvedValue([]);
    render(await Footer({}));
    expect(screen.queryByRole('link', { name: 'Quem somos' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Privacidade' }).getAttribute('href')).toBe(
      '/privacidade',
    );
  });
});
