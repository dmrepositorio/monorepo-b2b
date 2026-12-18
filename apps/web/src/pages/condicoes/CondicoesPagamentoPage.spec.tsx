import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CondicoesPagamentoPage from './CondicoesPagamentoPage';
import * as api from '../../lib/api';

const neg = (codtipvenda: number, descricao: string, desconto = 2): api.NegociacaoErp => ({
  codtipvenda,
  descricao,
  do_vendedor: false,
  pix: false,
  juro_no_preco: 0,
  desconto_maximo: desconto,
  valor_maximo: null,
});

const COND: api.CondicaoPagamento = {
  codtipvenda: 20,
  descricao: 'BOLETO 30/60',
  ativa_no_erp: true,
  taxa_erp: 3,
  prazo: '30/60',
  desconto_maximo: 5,
  valor_maximo: 50000,
  updated_at: '2026-12-15T10:00:00.000Z',
};

function renderizar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CondicoesPagamentoPage />
    </QueryClientProvider>,
  );
}

const erroApi = (msg: string) => ({ response: { data: { status: 'error', error: msg } } });

describe('CondicoesPagamentoPage', () => {
  beforeEach(() => {
    vi.spyOn(api, 'listNegociacoes').mockResolvedValue([neg(10, 'A VISTA'), neg(20, 'BOLETO 30/60', 5)]);
    vi.spyOn(api, 'listCondicoesPagamento').mockResolvedValue([
      COND,
      { ...COND, codtipvenda: 99, descricao: null, ativa_no_erp: false, taxa_erp: null },
    ]);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('junta as negociações do ERP com as condições cadastradas', async () => {
    renderizar();
    expect(await screen.findByText('A VISTA')).toBeTruthy();
    expect(screen.getByText('Padrão do ERP')).toBeTruthy();
    expect((screen.getByLabelText('Prazo de 20 BOLETO 30/60') as HTMLInputElement).value).toBe('30/60');
    expect((screen.getByLabelText('Valor máximo de 20 BOLETO 30/60') as HTMLInputElement).value).toBe('50000');
    // Sem cadastro, o desconto do ERP vira dica, não valor.
    const descontoAVista = screen.getByLabelText('Desconto máximo de 10 A VISTA') as HTMLInputElement;
    expect(descontoAVista.value).toBe('');
    expect(descontoAVista.placeholder).toBe('ERP: 2');
    expect(screen.getByText('inativa no ERP')).toBeTruthy();
  });

  it('salva prazo, desconto e valor máximo da negociação', async () => {
    const salvar = vi.spyOn(api, 'salvarCondicaoPagamento').mockResolvedValue(COND);
    renderizar();
    await screen.findByText('A VISTA');
    fireEvent.change(screen.getByLabelText('Prazo de 10 A VISTA'), { target: { value: ' 0 ' } });
    fireEvent.change(screen.getByLabelText('Desconto máximo de 10 A VISTA'), { target: { value: '7.5' } });
    fireEvent.change(screen.getByLabelText('Valor máximo de 10 A VISTA'), { target: { value: '1200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar 10 A VISTA' }));
    await waitFor(() =>
      expect(salvar).toHaveBeenCalledWith(10, { prazo: '0', desconto_maximo: 7.5, valor_maximo: 1200 }),
    );
    expect(await screen.findByText('Salvo.')).toBeTruthy();
  });

  it('remove a condição e não deixa salvar desconto acima de 100', async () => {
    const remover = vi
      .spyOn(api, 'removerCondicaoPagamento')
      .mockResolvedValue({ removida: true, codtipvenda: 20 });
    renderizar();
    await screen.findByText('A VISTA');
    fireEvent.change(screen.getByLabelText('Desconto máximo de 10 A VISTA'), { target: { value: '120' } });
    expect((screen.getByRole('button', { name: 'Salvar 10 A VISTA' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Remover 20 BOLETO 30/60' }));
    await waitFor(() => expect(remover).toHaveBeenCalledWith(20));
  });

  it('mostra o erro da API ao salvar', async () => {
    vi.spyOn(api, 'salvarCondicaoPagamento').mockRejectedValue(
      erroApi('Negociação 10 não está ativa no ERP.'),
    );
    renderizar();
    await screen.findByText('A VISTA');
    fireEvent.change(screen.getByLabelText('Prazo de 10 A VISTA'), { target: { value: '28' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar 10 A VISTA' }));
    expect(await screen.findByText('Negociação 10 não está ativa no ERP.')).toBeTruthy();
  });

  it('sem a lista do ERP, avisa e mostra só as cadastradas', async () => {
    vi.mocked(api.listNegociacoes).mockRejectedValue(erroApi('Gateway fora do ar'));
    renderizar();
    expect(await screen.findByText(/Não foi possível carregar as negociações do ERP/)).toBeTruthy();
    expect(screen.getByText('BOLETO 30/60')).toBeTruthy();
    expect(screen.queryByText('A VISTA')).toBeNull();
  });
});
