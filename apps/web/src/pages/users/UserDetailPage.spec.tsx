import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as api from '../../lib/api';
import UserDetailPage from './UserDetailPage';

const conta = { id: 3, nome: 'Ana', email: 'ana@exemplo.com', perfil: 'vendedor', codvend: 9, liberado: true, permissoes: [], vinculos: ['vendor'], tem_senha_local: true, created_at: null };
const v = (codvend: number, nome: string, ativo = true) => ({ codvend, nome, ativo, tipo: 4, removido_no_erp: false });

beforeEach(() => {
  vi.spyOn(api, 'getUser').mockResolvedValue(conta as never);
  vi.spyOn(api, 'getPermissionsCatalog').mockResolvedValue({ areas: [], perfis: {} } as never);
  vi.spyOn(api, 'listVendedoresErp').mockResolvedValue([v(9, 'ANA'), v(12, 'BRUNO'), v(30, 'CARLOS', false)] as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/usuarios/3']}>
        <Routes>
          <Route path="/usuarios/:id" element={<UserDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('troca o CODVEND escolhendo na lista e avisa que a pessoa entra de novo', async () => {
  const salvar = vi.spyOn(api, 'updateUser').mockResolvedValue(conta as never);
  const campo = (await screen.findByRole('combobox', { name: /CODVEND/ })) as HTMLInputElement;
  await waitFor(() => expect(campo.value).toBe('ANA'));
  fireEvent.click(campo);
  expect(screen.getByRole('option', { name: /BRUNO/ })).toBeTruthy();
  expect(screen.queryByRole('option', { name: /CARLOS/ })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Salvar dados' }));
  await waitFor(() => expect(salvar).toHaveBeenCalledTimes(1));
  expect(salvar.mock.calls[0][1]).not.toHaveProperty('seller_code');

  fireEvent.change(campo, { target: { value: 'bru' } });
  fireEvent.click(screen.getByRole('option', { name: /BRUNO/ }));
  expect(screen.getByText(/precisará entrar de novo/)).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: 'Salvar dados' }));
  await waitFor(() => expect(salvar).toHaveBeenCalledTimes(2));
  expect(salvar.mock.calls[1][1]).toMatchObject({ seller_code: 12 });
});
