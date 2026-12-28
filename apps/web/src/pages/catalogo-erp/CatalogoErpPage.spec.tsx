import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialogos } from '../../components/ui/dialogos';
import CatalogoErpPage from './CatalogoErpPage';
import * as api from '../../lib/api';
import * as catalogoApi from '../../lib/catalogo-erp-api';

const ULTIMA: api.StatusEspelho = {
  rodando: false,
  tipo: 'alteracoes',
  iniciado_em: '2026-12-15T09:59:00.000Z',
  terminado_em: '2026-12-15T10:00:00.000Z',
  lidos: 120,
  gravados: 118,
  removidos: 2,
  erro: null,
};

const ESPELHO: api.EspelhoProdutos = {
  configurado: true,
  produtos: 15234,
  estoque: 40210,
  ultima_completa: '2026-12-14T03:00:00.000Z',
  ultimo_estoque: '2026-12-15T10:05:00.000Z',
  ultima: ULTIMA,
  ultima_estoque: { ...ULTIMA, tipo: 'completa', erro: 'Gateway respondeu 502' },
};

function renderizar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CatalogoErpPage />
      <Dialogos />
    </QueryClientProvider>,
  );
}

const erroApi = (msg: string) => ({ response: { data: { status: 'error', error: msg } } });

describe('CatalogoErpPage', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getEspelhoProdutos').mockResolvedValue(ESPELHO);
    vi.spyOn(api, 'getLocaisVenda').mockResolvedValue({ todos: true, locais: [] });
    vi.spyOn(catalogoApi, 'getGruposLiberados').mockResolvedValue({ todos: false, grupos: [] });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('mostra contagens, última carga e o erro do saldo', async () => {
    renderizar();
    expect(await screen.findByText('15.234')).toBeTruthy();
    expect(screen.getByText('40.210')).toBeTruthy();
    expect(screen.getByText(/Produtos: última carga das alterações em .*120 lidos, 118 gravados, 2 removidos/)).toBeTruthy();
    expect(screen.getByText(/Saldo: a última carga falhou .*Gateway respondeu 502/)).toBeTruthy();
    // Estado como etiqueta Badge (não texto solto): classe base + variante (CA-03).
    expect(screen.getByText('Atualizado').className).toMatch(/rounded-md/);
    expect(screen.getByText('Atualizado').className).toMatch(/text-success/);
    expect(screen.getByText('Falhou').className).toMatch(/rounded-md/);
    expect(screen.getByText('Falhou').className).toMatch(/bg-destructive/);
    expect((screen.getByLabelText('Todos os locais') as HTMLInputElement).checked).toBe(true);
  });

  it('mostra a etiqueta Carregando com uma carga em andamento', async () => {
    vi.mocked(api.getEspelhoProdutos).mockResolvedValue({
      ...ESPELHO,
      ultima: { ...ULTIMA, rodando: true, terminado_em: null, erro: null },
    });
    renderizar();
    // rodando → terceiro estado, também como Badge (classe base + variante padrão) (CA-03).
    const carregando = await screen.findByText('Carregando');
    expect(carregando.className).toMatch(/rounded-md/);
    expect(carregando.className).toMatch(/bg-primary/);
  });

  it('dispara a carga de produtos, a completa e a do saldo', async () => {
    const sinc = vi.spyOn(api, 'sincronizarEspelho').mockResolvedValue(ESPELHO);
    renderizar();
    await screen.findByText('15.234');
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar produtos' }));
    await waitFor(() => expect(sinc).toHaveBeenCalledTimes(1));
    expect(sinc.mock.calls[0][0]).toEqual({});
    fireEvent.click(screen.getByRole('button', { name: 'Carga completa' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reler tudo' }));
    await waitFor(() => expect(sinc).toHaveBeenCalledTimes(2));
    expect(sinc.mock.calls[1][0]).toEqual({ completa: true });
    fireEvent.click(screen.getByRole('button', { name: 'Reler saldo' }));
    await waitFor(() => expect(sinc).toHaveBeenCalledTimes(3));
    expect(sinc.mock.calls[2][0]).toEqual({ estoque: true });
  });

  it('sem Gateway, bloqueia os botões e mostra o erro da API ao disparar', async () => {
    vi.mocked(api.getEspelhoProdutos).mockResolvedValue({ ...ESPELHO, configurado: false });
    renderizar();
    expect(await screen.findByText(/API Gateway do Sankhya não está configurada/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Atualizar produtos' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('erro ao iniciar a carga', async () => {
    vi.spyOn(api, 'sincronizarEspelho').mockRejectedValue(erroApi('Configure a API Gateway do Sankhya antes.'));
    renderizar();
    await screen.findByText('15.234');
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar produtos' }));
    expect(await screen.findByText('Configure a API Gateway do Sankhya antes.')).toBeTruthy();
  });

  it('salva só alguns locais e volta para todos', async () => {
    const salvar = vi
      .spyOn(api, 'salvarLocaisVenda')
      .mockResolvedValueOnce({ todos: false, locais: [1, 101] })
      .mockResolvedValueOnce({ todos: true, locais: [] });
    renderizar();
    await screen.findByText('15.234');
    fireEvent.click(screen.getByLabelText('Só estes locais'));
    fireEvent.change(screen.getByLabelText(/Códigos dos locais/), { target: { value: '1, 101 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(salvar).toHaveBeenCalledWith([1, 101]));
    expect(await screen.findByText('Salvo.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Todos os locais'));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(salvar).toHaveBeenLastCalledWith([]));
  });

  it('local inválido não vai para a API', async () => {
    const salvar = vi.spyOn(api, 'salvarLocaisVenda');
    renderizar();
    await screen.findByText('15.234');
    fireEvent.click(screen.getByLabelText('Só estes locais'));
    fireEvent.change(screen.getByLabelText(/Códigos dos locais/), { target: { value: '1, abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText(/Use códigos de local inteiros/)).toBeTruthy();
    expect(salvar).not.toHaveBeenCalled();
  });
});
