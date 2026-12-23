import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialogos } from '../../components/ui/dialogos';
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
      <Dialogos />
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
      { codvend: 9, mes: '2026-12', valor: 150000, editavel: true },
      { codvend: 31, mes: '2026-12', valor: 1000, editavel: false },
    ]);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('mostra os vendedores ativos com e sem meta, e o total do que está na tela', async () => {
    renderizar();
    expect(await screen.findByText('ANA')).toBeTruthy();
    expect(api.listMetas).toHaveBeenCalledWith({ mes: '2026-12' });
    expect(screen.getAllByText(/R\$\s150\.000,00/)).toHaveLength(2);
    expect(screen.getByText('BRUNO')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Definir meta de BRUNO' })).toBeTruthy();
    expect(screen.queryByText('DORA INATIVA')).toBeNull();
  });

  it('filtra por situação, meta e tipo, e limpa os filtros', async () => {
    renderizar();
    await screen.findByText('ANA');
    fireEvent.change(screen.getByLabelText('Situação'), { target: { value: 'inativos' } });
    expect(screen.getByText('DORA INATIVA')).toBeTruthy();
    expect(screen.getByText('Dividida no Sankhya, altere por lá')).toBeTruthy();
    expect(screen.queryByText('ANA')).toBeNull();
    fireEvent.change(screen.getByLabelText('Meta'), { target: { value: 'sem' } });
    expect(screen.queryByText('DORA INATIVA')).toBeNull();
    expect(screen.getByText('CARLOS INATIVO')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(screen.getByText('ANA')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: '4' } });
    expect(screen.getByText('BRUNO')).toBeTruthy();
  });

  it('sem permissão de metas, só mostra', async () => {
    renderizar('gestor', ['admin.usuarios.ver']);
    await screen.findByText('ANA');
    expect(screen.queryByRole('button', { name: /meta de/ })).toBeNull();
  });

  it('define a meta; em conflito mostra o aviso e tenta com o valor relido', async () => {
    const salvar = vi.spyOn(api, 'salvarMeta').mockRejectedValueOnce(erroApi('A meta mudou no Sankhya'));
    renderizar();
    fireEvent.click(await screen.findByRole('button', { name: 'Definir meta de BRUNO' }));
    const campo = await screen.findByLabelText('Meta do mês (R$)');
    fireEvent.change(campo, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gravar no Sankhya' }));
    expect(await screen.findByText(/maior que zero/)).toBeTruthy();
    expect(salvar).not.toHaveBeenCalled();

    vi.mocked(api.listMetas).mockResolvedValue([{ codvend: 12, mes: '2026-12', valor: 7, editavel: true }]);
    fireEvent.change(campo, { target: { value: '1.500,50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gravar no Sankhya' }));
    expect(await screen.findByText('A meta mudou no Sankhya')).toBeTruthy();
    expect(salvar.mock.calls[0][0]).toEqual({ codvend: 12, mes: '2026-12', valor: 1500.5, anterior: 0 });

    await waitFor(() => expect(screen.getAllByText(/R\$\s7,00/).length).toBeGreaterThan(0));
    salvar.mockResolvedValueOnce({ codvend: 12, mes: '2026-12', valor: 1500.5, editavel: true });
    fireEvent.click(screen.getByRole('button', { name: 'Gravar no Sankhya' }));
    expect(await screen.findByText(/gravada no Sankhya\./)).toBeTruthy();
    expect(salvar.mock.calls[1][0]).toMatchObject({ valor: 1500.5, anterior: 7 });
  });

  it('tira a meta depois de confirmar', async () => {
    const salvar = vi.spyOn(api, 'salvarMeta').mockResolvedValue({ codvend: 9, mes: '2026-12', valor: 0, editavel: true });
    renderizar();
    fireEvent.click(await screen.findByRole('button', { name: 'Tirar meta de ANA' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Tirar meta' }));
    await waitFor(() => expect(salvar.mock.calls[0]?.[0]).toEqual({ codvend: 9, mes: '2026-12', valor: 0, anterior: 150000 }));
  });

  it('troca o mês pelas setas', async () => {
    renderizar();
    await screen.findByText('ANA');
    fireEvent.click(screen.getByRole('button', { name: 'Próximo mês' }));
    await waitFor(() => expect(api.listMetas).toHaveBeenLastCalledWith({ mes: '2027-01' }));
  });

  it('vendedor fora da lista de vendedores aparece pelo código', async () => {
    vi.mocked(api.listMetas).mockResolvedValue([{ codvend: 77, mes: '2026-12', valor: 10, editavel: true }]);
    renderizar();
    expect(await screen.findByText('Vendedor 77')).toBeTruthy();
  });

  it('erro ao carregar as metas', async () => {
    vi.mocked(api.listMetas).mockRejectedValue(erroApi('Falhou'));
    renderizar();
    expect(await screen.findByText('Não foi possível carregar as metas: Falhou')).toBeTruthy();
  });
});
