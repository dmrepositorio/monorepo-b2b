import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmar, perguntar, useDialogos } from '../../lib/dialogos';
import { Dialogos } from './dialogos';

function montar(aoClicar: () => void) {
  render(
    <>
      <button type="button" onClick={aoClicar}>
        Abrir
      </button>
      <Dialogos />
    </>,
  );
  const botao = screen.getByRole('button', { name: 'Abrir' });
  botao.focus();
  fireEvent.click(botao);
  return botao;
}

describe('Dialogos', () => {
  afterEach(() => {
    cleanup();
    useDialogos.setState({ atual: null });
  });

  it('confirmar: começa em Cancelar, responde true e devolve o foco', async () => {
    const fim = vi.fn();
    const botao = montar(() => void confirmar({ titulo: 'Apagar?', acao: 'Apagar', perigo: true }).then(fim));
    expect(await screen.findByRole('alertdialog', { name: 'Apagar?' })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancelar' })));
    expect(fim).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    await waitFor(() => expect(fim).toHaveBeenCalledWith(true));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(botao);
  });

  it.each([
    ['Cancelar', () => fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))],
    ['Esc', () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })],
    ['Fechar', () => fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))],
  ])('confirmar: %s responde false', async (_nome, sair) => {
    const fim = vi.fn();
    montar(() => void confirmar({ titulo: 'Apagar?', acao: 'Apagar' }).then(fim));
    await screen.findByRole('alertdialog');
    sair();
    await waitFor(() => expect(fim).toHaveBeenCalledWith(false));
  });

  it('perguntar: devolve os campos sem espaços nas pontas, ou null', async () => {
    const fim = vi.fn();
    const botao = montar(
      () =>
        void perguntar({
          titulo: 'Inserir imagem',
          acao: 'Inserir',
          campos: [
            { nome: 'src', rotulo: 'Endereço', inicial: 'https://' },
            { nome: 'alt', rotulo: 'Descrição' },
          ],
        }).then(fim),
    );
    const src = (await screen.findByLabelText('Endereço')) as HTMLInputElement;
    expect(src.value).toBe('https://');
    fireEvent.change(src, { target: { value: ' https://exemplo.com/a.png ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Inserir' }));
    await waitFor(() => expect(fim).toHaveBeenCalledWith({ src: 'https://exemplo.com/a.png', alt: '' }));

    fireEvent.click(botao);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(fim).toHaveBeenLastCalledWith(null));
  });
});
