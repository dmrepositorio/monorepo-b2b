import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainLayout } from './MainLayout';
import * as api from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';

describe('MainLayout: menu no celular', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.spyOn(api, 'getSettings').mockResolvedValue({} as api.Settings);
    vi.spyOn(api, 'getUsoGeocoding').mockResolvedValue({ configurado: false } as api.UsoGeocoding);
    useAuthStore.setState({ user: { nome: 'Ana', perfil: 'admin', permissoes: [] } as never });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/painel']}>
          <Routes>
            <Route element={<MainLayout />}>
              <Route path="/painel" element={<p>tela inicial</p>} />
              <Route path="/frete" element={<p>tela de frete</p>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('abre a gaveta e fecha ao escolher a tela', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Abrir menu' }));
    const gaveta = await screen.findByRole('dialog', { name: 'Menu' });
    fireEvent.click(within(gaveta).getByRole('link', { name: 'Frete' }));
    expect(await screen.findByText('tela de frete')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('fecha no Esc e devolve o foco ao botão', async () => {
    const botao = screen.getByRole('button', { name: 'Abrir menu' });
    botao.focus();
    fireEvent.click(botao);
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(botao));
  });
});
