import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MetasPage from './MetasPage';
import * as api from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';

const vend = (codvend: number, nome: string, extra: Partial<api.VendedorErp> = {}): api.VendedorErp => ({
  codvend,
  nome,
  ativo: true,
  tipo: 4,
  email: null,
  codemp: 1,
  nome_empresa: null,
  codparc: null,
  nome_parceiro: null,
  nome_gerente: null,
  nome_cencus: null,
  nome_regiao: null,
  codusu: null,
  nome_usuario: null,
  email_usuario: null,
  erro_leitura: null,
  removido_no_erp: false,
  sincronizado_em: null,
  ...extra,
});

function renderizar(perfil = 'admin', permissoes: string[] = []) {
  useAuthStore.setState({ user: { perfil, permissoes } as never });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MetasPage />
    </QueryClientProvider>,
  );
}

const erroApi = (msg: string) => ({ response: { data: { status: 'error', error: msg } } });

describe('MetasPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 18, 12));
    vi.spyOn(api, 'listVendedoresErp').mockResolvedValue([
      vend(9, 'ANA'),
      vend(12, 'BRUNO'),
      vend(30, 'CARLOS INATIVO', { ativo: false }),
      vend(31, 'DORA INATIVA', { ativo: false }),
    ]);
    vi.spyOn(api, 'listMetas').mockResolvedValue([
      { codvend: 9, mes: '2026-12', valor: 150000 },
      { codvend: 31, mes: '2026-12', valor: 1000 },
    ]);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('carrega o mês atual com vendedores ativos e as metas cadastradas', async () => {
    renderizar();
    expect(await screen.findByText('ANA')).toBeTruthy();
    expect(api.listMetas).toHaveBeenCalledWith({ mes: '2026-12' });
    expect((screen.getByLabelText('Meta de ANA') as HTMLInputElement).value).toBe('150000');
    expect((screen.getByLabelText('Meta de BRUNO') as HTMLInputElement).value).toBe('');
    // Inativo só aparece se já tem meta no mês.
    expect(screen.queryByText('CARLOS INATIVO')).toBeNull();
    expect(screen.getByText('DORA INATIVA')).toBeTruthy();
    expect(screen.getByText(/R\$\s151\.000,00/)).toBeTruthy();
  });

  it('troca o mês e salva a meta', async () => {
    const definir = vi.spyOn(api, 'definirMeta').mockResolvedValue({ codvend: 12, mes: '2027-01', valor: 80000.5 });
    renderizar();
    await screen.findByText('ANA');
    fireEvent.change(screen.getByLabelText('Mês'), { target: { value: '2027-01' } });
    await waitFor(() => expect(api.listMetas).toHaveBeenLastCalledWith({ mes: '2027-01' }));
    fireEvent.change(await screen.findByLabelText('Meta de BRUNO'), { target: { value: '80000.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar meta de BRUNO' }));
    await waitFor(() => expect(definir).toHaveBeenCalledWith(12, '2027-01', 80000.5));
    expect(await screen.findByText('Salvo.')).toBeTruthy();
  });

  it('apaga a meta e mostra erro da API', async () => {
    const remover = vi.spyOn(api, 'removerMeta').mockRejectedValue(erroApi('Mês inválido.'));
    renderizar();
    await screen.findByText('ANA');
    fireEvent.click(screen.getByRole('button', { name: 'Apagar meta de ANA' }));
    await waitFor(() => expect(remover).toHaveBeenCalledWith(9, '2026-12'));
    expect(await screen.findByText('Mês inválido.')).toBeTruthy();
  });

  it('sem permissão de gerenciar, só mostra as metas', async () => {
    renderizar('gestor', ['admin.usuarios.ver']);
    await screen.findByText('ANA');
    expect(screen.queryByLabelText('Meta de ANA')).toBeNull();
    expect(screen.getByText(/R\$\s150\.000,00/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Salvar meta/ })).toBeNull();
  });

  it('erro ao carregar as metas', async () => {
    vi.mocked(api.listMetas).mockRejectedValue(erroApi('Falhou'));
    renderizar();
    expect(await screen.findByText('Não foi possível carregar as metas: Falhou')).toBeTruthy();
  });
});
