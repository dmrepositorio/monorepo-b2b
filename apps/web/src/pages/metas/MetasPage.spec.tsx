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
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('carrega o mês atual com as metas do ERP, nomes dos vendedores e total, sem edição', async () => {
    renderizar();
    expect(await screen.findByText('ANA')).toBeTruthy();
    expect(api.listMetas).toHaveBeenCalledWith({ mes: '2026-12' });
    expect(screen.getByText(/R\$\s150\.000,00/)).toBeTruthy();
    // Só quem tem meta no mês aparece; inativo com meta fica marcado.
    expect(screen.queryByText('BRUNO')).toBeNull();
    expect(screen.getByText('DORA INATIVA')).toBeTruthy();
    expect(screen.getByText('inativo')).toBeTruthy();
    expect(screen.getByText(/R\$\s151\.000,00/)).toBeTruthy();
    // Somente leitura: sem campo nem botão de salvar/apagar.
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('avisa que o cadastro é feito no Sankhya', async () => {
    renderizar('gestor', ['admin.usuarios.ver']);
    await screen.findByText('ANA');
    expect(screen.getByRole('note').textContent).toMatch(/cadastro das metas é feito no Sankhya/);
  });

  it('troca o mês e relê do ERP; mês sem meta mostra o aviso', async () => {
    renderizar();
    await screen.findByText('ANA');
    vi.mocked(api.listMetas).mockResolvedValue([]);
    fireEvent.change(screen.getByLabelText('Mês'), { target: { value: '2027-01' } });
    await waitFor(() => expect(api.listMetas).toHaveBeenLastCalledWith({ mes: '2027-01' }));
    expect(await screen.findByText(/Nenhuma meta cadastrada no Sankhya/)).toBeTruthy();
  });

  it('vendedor fora da lista de vendedores aparece pelo código', async () => {
    vi.mocked(api.listMetas).mockResolvedValue([{ codvend: 77, mes: '2026-12', valor: 10 }]);
    renderizar();
    expect(await screen.findByText('Vendedor 77')).toBeTruthy();
  });

  it('erro ao carregar as metas', async () => {
    vi.mocked(api.listMetas).mockRejectedValue(erroApi('Falhou'));
    renderizar();
    expect(await screen.findByText('Não foi possível carregar as metas: Falhou')).toBeTruthy();
  });
});
