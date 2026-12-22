// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MarcaProvider } from '@/features/marca/marca-provider';
import { SearchBar } from './SearchBar';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/features/auth/session-provider', () => ({
  useSession: () => ({ logado: true }),
}));
vi.mock('./use-sugestoes', () => ({
  useSugestoes: () => ({ itens: [], carregando: false, minimo: 2 }),
}));

afterEach(cleanup);

function renderizar(
  propria: boolean,
  variant: 'home' | 'default',
  recursos: Record<string, boolean> = {},
) {
  return render(
    <MarcaProvider
      logoUrl={null}
      nome={propria ? 'SV Assistec' : 'Social'}
      propria={propria}
      recursos={recursos}
    >
      <SearchBar variant={variant} />
    </MarcaProvider>,
  );
}

describe('SearchBar: busca por veículo só na loja da Social', () => {
  for (const variant of ['home', 'default'] as const) {
    it(`${variant}: Social mostra montadora, veículo e placa`, () => {
      const { container } = renderizar(false, variant);
      expect(screen.getByLabelText('Buscar pelo veículo')).toBeTruthy();
      expect(container.innerHTML).toContain('Montadora');
    });

    it(`${variant}: outra empresa vê só a busca de produtos`, () => {
      const { container } = renderizar(true, variant);
      expect(screen.getByLabelText('Buscar produtos')).toBeTruthy();
      expect(screen.queryByLabelText('Buscar pelo veículo')).toBeNull();
      expect(container.textContent).not.toMatch(/Montadora|veículo|placa/i);
      expect(container.innerHTML).not.toContain('Gol G5');
    });
  }

  it('Social com o recurso de busca por veículo desligado vê só a busca de produtos', () => {
    const { container } = renderizar(false, 'home', { busca_veiculo: false });
    expect(screen.queryByLabelText('Buscar pelo veículo')).toBeNull();
    expect(container.innerHTML).not.toContain('Montadora');
  });
});
