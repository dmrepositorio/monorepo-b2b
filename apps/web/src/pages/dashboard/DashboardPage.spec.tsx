import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import DashboardPage from './DashboardPage';
import * as api from '../../lib/api';
import { erroPeriodo, periodoDe, textoPeriodo } from '../../lib/periodos';
import { useAuthStore } from '../../store/auth.store';

const ped = (quantidade: number, valor = 0, a_confirmar = 0) => ({ quantidade, valor, a_confirmar });
const vendas = (extra: Partial<api.InicioVendas> = {}): api.InicioVendas => ({
  periodo: { de: '2026-12-01', ate: '2026-12-24' },
  anterior: { de: '2026-11-01', ate: '2026-11-24' },
  atual: {
    vendas: { valor: 1500, notas: 3, devolucoes: 100, ticket: 533.33 },
    pedidos: { b2b: ped(1, 50, 1), todos: ped(30, 9000, 6) },
  },
  antes: {
    vendas: { valor: 3000, notas: 2, devolucoes: 0, ticket: 0 },
    pedidos: { b2b: ped(0), todos: ped(20) },
  },
  ranking_vendedores: [{ codigo: 9, nome: 'ANA', valor: 1500, quantidade: 1 }],
  lido_em: '2026-12-24T12:00:00Z',
  ...extra,
});

function abrir(perfil = 'admin', permissoes: string[] = []) {
  useAuthStore.setState({ user: { id: 1, nome: 'Teste', perfil, permissoes } as never });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const bloco = async (nome: string) =>
  within((await screen.findByText(nome, { selector: 'dt' })).parentElement as HTMLElement);

beforeEach(() => {
  vi.spyOn(api, 'getSettings').mockResolvedValue({ recursos: null } as never);
  vi.spyOn(api, 'getInicioGeral').mockResolvedValue({
    usuarios: { total: 4, ativos: 3, empresas: 1 },
    vendedores: { ativos: 37, total: 40, com_acesso: 2 },
    avisos: [
      { tipo: 'acesso_indevido', quantidade: 1, detalhe: 'BRUNO' },
      { tipo: 'sincronizacao', quantidade: 1, detalhe: 'vendedores' },
    ],
  });
  vi.spyOn(api, 'getInicioVendas').mockResolvedValue(vendas());
  vi.spyOn(api, 'getInicioProdutos').mockResolvedValue({
    periodo: { de: '', ate: '' },
    produtos: [{ codigo: 1, nome: 'BATERIA', valor: 900, quantidade: 2 }],
    servicos: [],
    lido_em: '',
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Início', () => {
  it('mostra os totais comparados, os rankings e os avisos com atalho', async () => {
    abrir();
    const vendido = await bloco('Valor vendido');
    expect(await vendido.findByText(/1\.500,00/)).toBeTruthy();
    expect(vendido.getByText(/50% a menos/)).toBeTruthy();
    expect(vendido.getByText(/100,00 de devoluções/)).toBeTruthy();
    expect(screen.getByText(/comparado com 01\/11 a 24\/11\/2026/)).toBeTruthy();
    expect((await bloco('Usuários com acesso')).getByText('3')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Vendedores que mais venderam' }).textContent).toContain('ANA');
    expect((await screen.findByRole('table', { name: 'Produtos mais vendidos' })).textContent).toContain('2 unidades');
    expect(screen.getByText(/BRUNO está sem cadastro ativo/)).toBeTruthy();
    // Falha só dos vendedores leva à tela deles, não ao catálogo.
    expect(screen.getAllByRole('link', { name: 'Ver vendedores' })).toHaveLength(2);
  });

  it('troca entre os pedidos do B2B e todos os do Sankhya', async () => {
    abrir();
    expect(await (await bloco('Pedidos pelo B2B')).findByText('1')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Pedidos'), { target: { value: 'todos' } });
    const todos = await bloco('Pedidos no Sankhya');
    expect(todos.getByText('30')).toBeTruthy();
    expect(todos.getByText(/50% a mais/)).toBeTruthy();
    expect((await bloco('Pedidos a confirmar')).getByText('6')).toBeTruthy();
  });

  it('datas: começa do período da tela e não consulta com data inválida', async () => {
    abrir();
    await screen.findByText(/comparado com/);
    fireEvent.change(screen.getByLabelText('Período'), { target: { value: 'outro' } });
    expect((screen.getByLabelText('De') as HTMLInputElement).value).toBe(periodoDe('mes').de);
    const antes = vi.mocked(api.getInicioVendas).mock.calls.length;
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2020-01-01' } });
    expect(screen.getByRole('alert').textContent).toContain('até 3 meses');
    expect(screen.queryByText(/1\.500,00/)).toBeNull();
    expect(vi.mocked(api.getInicioVendas).mock.calls.length).toBe(antes);
  });

  it('sem dados explica; com erro no Sankhya, as contas continuam e dá para tentar de novo', async () => {
    vi.mocked(api.getInicioProdutos).mockResolvedValue({ periodo: { de: '', ate: '' }, produtos: [], servicos: [], lido_em: '' });
    vi.mocked(api.getInicioVendas).mockRejectedValueOnce(new Error('caiu'));
    abrir();
    expect(await screen.findByText('Nenhum produto vendido neste período.')).toBeTruthy();
    const botoes = await screen.findAllByRole('button', { name: 'Tentar de novo' });
    expect((await bloco('Usuários com acesso')).getByText('3')).toBeTruthy();
    fireEvent.click(botoes[0]);
    expect(await (await bloco('Valor vendido')).findByText(/1\.500,00/)).toBeTruthy();
  });

  it('sem a permissão, mostra só as telas da pessoa e não consulta', async () => {
    abrir('supervisor', ['admin.fichas.ver']);
    expect(screen.getByRole('link', { name: 'Fichas de visita' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Usuários' })).toBeNull();
    expect(api.getInicioVendas).not.toHaveBeenCalled();
    expect(api.getInicioGeral).not.toHaveBeenCalled();
  });
});

it('períodos prontos e limite', () => {
  const h = '2026-03-24';
  expect(periodoDe('mes', h)).toEqual({ de: '2026-03-01', ate: h });
  expect(periodoDe('mes_passado', h)).toEqual({ de: '2026-02-01', ate: '2026-02-28' });
  expect(periodoDe('7dias', h)).toEqual({ de: '2026-03-18', ate: h });
  expect(erroPeriodo(periodoDe('90dias', h))).toBeNull();
  expect(erroPeriodo({ de: '2026-10-01', ate: '2026-12-31' })).toBeNull();
  expect(erroPeriodo({ de: '2026-09-30', ate: '2026-12-31' })).toContain('3 meses');
  expect(textoPeriodo({ de: '2025-12-18', ate: '2026-01-02' })).toBe('18/12/2025 a 02/01/2026');
});
