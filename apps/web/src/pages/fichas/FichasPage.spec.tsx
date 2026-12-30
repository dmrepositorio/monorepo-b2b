import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FichasPage from './FichasPage';
import * as fichasApi from '../../lib/fichas.api';

const RESUMO: fichasApi.FichaResumo = {
  id: 1,
  vendedor: { codvend: 7, nome: 'Vendedor Sete' },
  codigo_cliente: '0001',
  regiao: 'Centro',
  cidade: 'Belo Horizonte',
  cnpj: '12345678000190',
  created_at: '2026-07-10T13:00:00.000Z',
  fotos_count: 2,
};

const DETALHE: fichasApi.FichaDetalhe = {
  ...RESUMO,
  telefone_fixo: '3133334444',
  celular: '31999990000',
  email: 'cliente@exemplo.com',
  responsavel_financeiro: 'Fulano',
  tipo_cadastro: 'novo',
  contrato_social: true,
  observacoes: 'cliente novo',
  fotos: [
    { id: 9, url: 'https://fichas/f/9.jpg', mime: 'image/jpeg', bytes: 1234 },
    { id: 10, url: 'https://fichas/f/10.jpg', mime: 'image/jpeg', bytes: 2345 },
    { id: 11, url: 'https://fichas/f/11.jpg', mime: 'image/jpeg', bytes: 3456 },
  ],
};

function renderizar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <FichasPage />
    </QueryClientProvider>,
  );
}

describe('FichasPage — fichas de visita (#60)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.spyOn(fichasApi, 'listFichas').mockResolvedValue([RESUMO]);
    vi.spyOn(fichasApi, 'getFicha').mockResolvedValue(DETALHE);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lista com o vendedor e a contagem de fotos, e mostra a origem', async () => {
    renderizar();
    expect(await screen.findByText('Vendedor Sete (7)')).toBeTruthy();
    // Origem explicada.
    expect(screen.getByText(/levanta em campo pelo\s+aplicativo/i)).toBeTruthy();
    // Filtros rotulados.
    expect(screen.getByLabelText('De')).toBeTruthy();
    expect(screen.getByLabelText('Até')).toBeTruthy();
    expect(screen.getByLabelText('Código do vendedor')).toBeTruthy();
    expect(screen.getByLabelText('CNPJ')).toBeTruthy();
    // A contagem de fotos aparece na linha (remover o indicador quebra isto).
    expect(screen.getByLabelText('2 fotos')).toBeTruthy();
  });

  it('aplica o filtro por CNPJ ao enviar', async () => {
    renderizar();
    await screen.findByText('Vendedor Sete (7)');
    fireEvent.change(screen.getByLabelText('CNPJ'), { target: { value: '12.345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    await waitFor(() =>
      expect(fichasApi.listFichas).toHaveBeenCalledWith(
        expect.objectContaining({ cnpj: '12.345' }),
      ),
    );
  });

  it('abre o detalhe em modal com dados e fotos', async () => {
    renderizar();
    await screen.findByText('Vendedor Sete (7)');
    fireEvent.click(screen.getByRole('button', { name: 'Ver ficha' }));

    await waitFor(() => expect(fichasApi.getFicha).toHaveBeenCalledWith(1));
    const dialogo = await screen.findByRole('dialog');
    expect(dialogo).toBeTruthy();
    expect(await screen.findByText('cliente@exemplo.com')).toBeTruthy();

    // Os dados usam o bloco de duas colunas, com Observações em linha inteira.
    const dados = dialogo.querySelector('.ficha-dados');
    expect(dados).toBeTruthy();
    expect(dialogo.querySelector('.ficha-dado--amplo')).toBeTruthy();

    // As três fotos aparecem na faixa, cada uma como miniatura clicável.
    expect(dialogo.querySelector('.ficha-fotos')).toBeTruthy();
    const miniaturas = screen.getAllByRole('button', { name: /Ampliar foto/ });
    expect(miniaturas).toHaveLength(3);
    const foto = screen.getByAltText('Foto 9 da ficha') as HTMLImageElement;
    expect(foto.getAttribute('src')).toBe('https://fichas/f/9.jpg');

    // Fechar volta à lista: o diálogo some e a linha continua lá.
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Vendedor Sete (7)')).toBeTruthy();
  });

  it('amplia a foto do detalhe num segundo diálogo', async () => {
    renderizar();
    await screen.findByText('Vendedor Sete (7)');
    fireEvent.click(screen.getByRole('button', { name: 'Ver ficha' }));
    await screen.findByText('cliente@exemplo.com');

    // Antes de ampliar existe só o diálogo do detalhe ("Ficha de visita"),
    // não o da foto.
    expect(screen.getByRole('dialog', { name: 'Ficha de visita' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Foto da ficha' })).toBeNull();

    fireEvent.click(screen.getAllByRole('button', { name: /Ampliar foto/ })[0]);

    // A ampliação é um segundo diálogo distinto — localizado pelo papel e nome —
    // e a imagem grande está dentro dele.
    const dialogoFoto = await screen.findByRole('dialog', { name: 'Foto da ficha' });
    expect(within(dialogoFoto).getByAltText('Foto 9 ampliada')).toBeTruthy();

    // Os dados do detalhe (o e-mail) NÃO estão nesse diálogo da foto, mas
    // seguem no DOM: o detalhe continua montado atrás, a foto abriu à parte —
    // não embutida no primeiro diálogo.
    expect(within(dialogoFoto).queryByText('cliente@exemplo.com')).toBeNull();
    expect(screen.getByText('cliente@exemplo.com')).toBeTruthy();
  });
});
