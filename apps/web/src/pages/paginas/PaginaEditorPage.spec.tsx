import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PaginaEditorPage from './PaginaEditorPage';
import * as paginasApi from '../../lib/paginas.api';

// O RichEditor é TipTap (pesado no jsdom); trocamos por um textarea simples.
// O que este teste prova é a tela da página: rodapé, ordem, prévia e salvar.
vi.mock('../../components/editor/RichEditor', () => ({
  RichEditor: ({ valor, onChange }: { valor: string; onChange: (v: string) => void }) => (
    <textarea aria-label="conteudo" value={valor} onChange={(e) => onChange(e.target.value)} />
  ),
}));

const PAGINA: paginasApi.Pagina = {
  id: 5,
  slug: 'privacidade',
  titulo: 'Privacidade',
  conteudo: '<p>Texto da página</p>',
  publicada: true,
  no_rodape: false,
  ordem: 0,
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-01T10:00:00.000Z',
};

function renderizar() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/paginas/5']}>
        <Routes>
          <Route path="/paginas/:id" element={<PaginaEditorPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PaginaEditorPage — rodapé, ordem e prévia (#60)', () => {
  beforeEach(() => {
    // O jsdom não tem ResizeObserver, que o Switch do Radix usa.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.spyOn(paginasApi, 'getPagina').mockResolvedValue(PAGINA);
    vi.spyOn(paginasApi, 'atualizarPagina').mockResolvedValue(PAGINA);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('mostra o controle de rodapé e revela a ordem ao ligar', async () => {
    renderizar();
    const rodape = await screen.findByLabelText('Mostrar no rodapé da loja');
    expect(rodape).toBeTruthy();
    // Desligado, a ordem não aparece.
    expect(screen.queryByLabelText('Ordem no rodapé')).toBeNull();
    fireEvent.click(rodape);
    expect(await screen.findByLabelText('Ordem no rodapé')).toBeTruthy();
  });

  it('pré-visualiza a edição não salva, isolada de scripts', async () => {
    renderizar();
    await screen.findByLabelText('Mostrar no rodapé da loja');
    // Sem prévia, não há a região.
    expect(screen.queryByRole('region', { name: 'Prévia da página' })).toBeNull();

    // Edição ainda NÃO salva, com um payload que tentaria rodar na sessão.
    fireEvent.change(screen.getByLabelText('conteudo'), {
      target: { value: '<p>Rascunho vivo</p><img src=x onerror="window.__xss=1">' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Pré-visualizar' }));
    const previa = await screen.findByRole('region', { name: 'Prévia da página' });
    const frame = within(previa).getByTitle('Prévia da página') as HTMLIFrameElement;

    // A prévia reflete a edição ainda não salva (não só o conteúdo carregado).
    expect(frame.getAttribute('srcdoc')).toContain('Rascunho vivo');
    // E roda isolada: iframe com sandbox vazio (sem allow-scripts), então o
    // onerror do payload nunca executa — a correção do achado de segurança.
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('sandbox')).not.toContain('allow-scripts');
  });

  it('salva com no_rodape e ordem', async () => {
    renderizar();
    const rodape = await screen.findByLabelText('Mostrar no rodapé da loja');
    fireEvent.click(rodape);
    fireEvent.change(await screen.findByLabelText('Ordem no rodapé'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(paginasApi.atualizarPagina).toHaveBeenCalled());
    expect(vi.mocked(paginasApi.atualizarPagina).mock.calls[0]).toEqual([
      5,
      expect.objectContaining({ no_rodape: true, ordem: 3 }),
    ]);
  });
});
