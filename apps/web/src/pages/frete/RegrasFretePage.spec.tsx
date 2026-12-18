import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RegrasFretePage from './RegrasFretePage';
import * as api from '../../lib/api';

const REGRA: api.RegraFrete = {
  id: 7,
  codparctransp: 25739,
  transportadora: 'TRANSPORTES RAPIDO',
  coduf: 9,
  codcid: null,
  valor_min: 0,
  valor_max: 999.99,
  cif_fob: 'F',
  vlrfrete: 45,
  tipo: 'Rodoviário',
  descricao: 'Até 3 dias',
  prioridade: 0,
  padrao: true,
  ativo: true,
  updated_at: '2026-12-15T10:00:00.000Z',
};

function renderizar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <RegrasFretePage />
    </QueryClientProvider>,
  );
}

const erroApi = (msg: string) => ({ response: { data: { status: 'error', error: msg } } });

describe('RegrasFretePage', () => {
  beforeEach(() => {
    vi.spyOn(api, 'listRegrasFrete').mockResolvedValue([REGRA]);
    vi.spyOn(api, 'buscarTransportadoras').mockResolvedValue([
      { codparc: 25739, nomeparc: 'TRANSPORTES RAPIDO', razaosocial: null, cgc_cpf: null },
      { codparc: 31000, nomeparc: 'TRANSLOG', razaosocial: null, cgc_cpf: '11222333000181' },
    ]);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lista as regras com faixa, tipo e valor', async () => {
    renderizar();
    expect(await screen.findByText('TRANSPORTES RAPIDO')).toBeTruthy();
    expect(screen.getByText(/R\$\s0,00 a R\$\s999,99/)).toBeTruthy();
    expect(screen.getByText('FOB')).toBeTruthy();
    expect(screen.getByText(/R\$\s45,00/)).toBeTruthy();
    expect(screen.queryByText(/Nenhuma regra de frete ativa/)).toBeNull();
  });

  it('sem regra ativa, avisa que a loja e o app ficam sem frete', async () => {
    vi.mocked(api.listRegrasFrete).mockResolvedValue([{ ...REGRA, ativo: false }]);
    renderizar();
    const aviso = await screen.findByRole('alert');
    expect(aviso.textContent).toMatch(/a loja e o app ficam sem opção de frete/);
  });

  it('cria regra escolhendo a transportadora pela busca', async () => {
    const criar = vi.spyOn(api, 'criarRegraFrete').mockResolvedValue({ ...REGRA, id: 8 });
    renderizar();
    await screen.findByText('TRANSPORTES RAPIDO');
    fireEvent.click(screen.getByRole('button', { name: 'Nova regra' }));
    const modal = screen.getByRole('dialog');
    fireEvent.change(within(modal).getByLabelText('Transportadora'), { target: { value: 'tran' } });
    fireEvent.click(await within(modal).findByRole('button', { name: /TRANSLOG \(31000\)/ }));
    await waitFor(() => expect(api.buscarTransportadoras).toHaveBeenCalledWith('tran', 15));
    fireEvent.change(within(modal).getByLabelText(/UF \(CODUF\)/), { target: { value: '9' } });
    fireEvent.change(within(modal).getByLabelText(/Cidade \(CODCID\)/), { target: { value: '1234' } });
    fireEvent.change(within(modal).getByLabelText('Total a partir de (R$)'), { target: { value: '1000' } });
    fireEvent.change(within(modal).getByLabelText('Tipo de frete'), { target: { value: 'C' } });
    fireEvent.click(within(modal).getByRole('button', { name: 'Salvar regra' }));
    await waitFor(() =>
      expect(criar).toHaveBeenCalledWith({
        codparctransp: 31000,
        coduf: 9,
        codcid: 1234,
        valor_min: 1000,
        valor_max: null,
        cif_fob: 'C',
        vlrfrete: 0,
        tipo: null,
        descricao: null,
        prioridade: 0,
        padrao: false,
        ativo: true,
      }),
    );
    expect(await screen.findByText('Regra criada.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('edita a regra e mostra o erro da API sem fechar', async () => {
    const alterar = vi
      .spyOn(api, 'alterarRegraFrete')
      .mockRejectedValue(erroApi('O valor máximo da faixa é menor que o mínimo.'));
    renderizar();
    await screen.findByText('TRANSPORTES RAPIDO');
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    const modal = screen.getByRole('dialog');
    fireEvent.change(within(modal).getByLabelText('Valor do frete (R$)'), { target: { value: '50' } });
    fireEvent.click(within(modal).getByRole('button', { name: 'Salvar regra' }));
    await waitFor(() => expect(alterar).toHaveBeenCalled());
    expect(alterar.mock.calls[0][0]).toBe(7);
    expect(alterar.mock.calls[0][1]).toMatchObject({ codparctransp: 25739, vlrfrete: 50, valor_max: 999.99, padrao: true });
    expect(await within(modal).findByText('O valor máximo da faixa é menor que o mínimo.')).toBeTruthy();
  });

  it('cidade sem UF não vai para a API', async () => {
    const criar = vi.spyOn(api, 'criarRegraFrete');
    renderizar();
    await screen.findByText('TRANSPORTES RAPIDO');
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    const modal = screen.getByRole('dialog');
    fireEvent.change(within(modal).getByLabelText(/UF \(CODUF\)/), { target: { value: '' } });
    fireEvent.change(within(modal).getByLabelText(/Cidade \(CODCID\)/), { target: { value: '55' } });
    fireEvent.click(within(modal).getByRole('button', { name: 'Salvar regra' }));
    expect(await within(modal).findByText('Informe a UF da cidade.')).toBeTruthy();
    expect(criar).not.toHaveBeenCalled();
  });

  it('remove a regra', async () => {
    const remover = vi.spyOn(api, 'removerRegraFrete').mockResolvedValue({ removida: true, id: 7 });
    renderizar();
    await screen.findByText('TRANSPORTES RAPIDO');
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    await waitFor(() => expect(remover).toHaveBeenCalledWith(7));
  });

  it('erro ao carregar', async () => {
    vi.mocked(api.listRegrasFrete).mockRejectedValue(erroApi('Sem acesso'));
    renderizar();
    expect(await screen.findByText(/Não foi possível carregar as regras de frete: Sem acesso/)).toBeTruthy();
  });
});
