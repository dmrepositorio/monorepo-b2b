import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from './LoginPage';
import * as api from '../../lib/api';

describe('LoginPage', () => {
  beforeEach(() => {
    // O jsdom não tem ResizeObserver, que o Switch do Radix usa.
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.spyOn(api, 'getSettings').mockResolvedValue({ marca: { nome: 'SV Assistec' } } as api.Settings);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('abre no modo administrador e deixa trocar para vendedor', () => {
    expect(screen.getByLabelText('E-mail')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vendedor ou cliente' }));
    expect(screen.getByLabelText('Usuário')).toBeTruthy();
    expect(screen.queryByLabelText('E-mail')).toBeNull();
  });

  it('põe a tela e a empresa no título da aba', async () => {
    await waitFor(() => expect(document.title).toBe('Entrar · SV Assistec Admin'));
  });
});
