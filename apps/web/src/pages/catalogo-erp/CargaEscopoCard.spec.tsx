import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CargaEscopoCard from './CargaEscopoCard';
import * as api from '../../lib/api';
import * as catalogoApi from '../../lib/catalogo-erp-api';

const ESPELHO: api.EspelhoProdutos = {
  configurado: true,
  produtos: 100,
  estoque: 200,
  ultima_completa: null,
  ultimo_estoque: null,
  ultima: null,
  ultima_estoque: null,
};

function renderizar() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <CargaEscopoCard />
    </QueryClientProvider>,
  );
}

describe('CargaEscopoCard', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getEspelhoProdutos').mockResolvedValue(ESPELHO);
    vi.spyOn(catalogoApi, 'getGruposLiberados').mockResolvedValue({
      todos: false,
      grupos: [{ codigo: 990100, nome: 'Peças', grau: 1, existe: true }],
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const botaoPronto = async () => {
    const botao = (await screen.findByRole('button', {
      name: 'Carregar escopo',
    })) as HTMLButtonElement;
    await waitFor(() => expect(botao.disabled).toBe(false));
    return botao;
  };

  it('carrega um grupo escolhido pelo nome', async () => {
    const sinc = vi.spyOn(api, 'sincronizarEspelho').mockResolvedValue(ESPELHO);
    renderizar();
    expect(await screen.findByRole('option', { name: 'Peças' })).toBeTruthy();
    const botao = await botaoPronto();
    fireEvent.change(screen.getByLabelText('Grupo'), { target: { value: '990100' } });
    fireEvent.click(botao);
    await waitFor(() => expect(sinc).toHaveBeenCalled());
    expect(sinc.mock.calls[0][0]).toEqual({ codgrupoprod: 990100 });
  });

  it('carrega um produto pelo código', async () => {
    const sinc = vi.spyOn(api, 'sincronizarEspelho').mockResolvedValue(ESPELHO);
    renderizar();
    const botao = await botaoPronto();
    fireEvent.click(screen.getByLabelText('Por produto'));
    fireEvent.change(screen.getByLabelText(/Código do produto/), { target: { value: '1234' } });
    fireEvent.click(botao);
    await waitFor(() => expect(sinc).toHaveBeenCalled());
    expect(sinc.mock.calls[0][0]).toEqual({ codprod: 1234 });
  });

  it('sem grupo escolhido, avisa e não chama a API', async () => {
    const sinc = vi.spyOn(api, 'sincronizarEspelho');
    renderizar();
    const botao = await botaoPronto();
    fireEvent.click(botao);
    expect(await screen.findByText('Escolha um grupo.')).toBeTruthy();
    expect(sinc).not.toHaveBeenCalled();
  });

  it('enquanto uma carga roda, o botão fica bloqueado', async () => {
    vi.mocked(api.getEspelhoProdutos).mockResolvedValue({
      ...ESPELHO,
      ultima: {
        rodando: true,
        tipo: 'escopo',
        iniciado_em: '2026-12-26T10:00:00.000Z',
        terminado_em: null,
        lidos: 5,
        gravados: 0,
        removidos: 0,
        erro: null,
      },
    });
    renderizar();
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'Carregando…' }) as HTMLButtonElement).disabled,
      ).toBe(true),
    );
  });
});
