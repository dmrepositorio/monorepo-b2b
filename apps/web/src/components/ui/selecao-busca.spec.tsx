import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SelecaoBusca } from './selecao-busca';

const OPCOES = [
  { valor: 9, nome: 'ANA' },
  { valor: 12, nome: 'JOÃO', detalhe: 'Comprador', busca: 'jo@exemplo.com' },
  { valor: 30, nome: 'JOANA' },
];
afterEach(cleanup);

function Tela({ livre, aoMudar }: { livre?: boolean; aoMudar?: (v: number | null) => void }) {
  const [v, setV] = useState<number | null>(9);
  const [t, setT] = useState('');
  return (
    <SelecaoBusca
      rotulo="Pessoa"
      opcoes={OPCOES}
      valor={v}
      aoMudar={(n) => {
        aoMudar?.(n);
        setV(n);
      }}
      {...(livre ? { texto: t, aoDigitar: setT } : {})}
    />
  );
}
const campo = () => screen.getByRole('combobox', { name: 'Pessoa' }) as HTMLInputElement;
const nomes = () => screen.queryAllByRole('option').map((o) => o.textContent);

it('busca sem acento, por código e por e-mail, e escolhe pelo teclado', () => {
  const mudou = vi.fn();
  render(<Tela aoMudar={mudou} />);
  expect(campo().value).toBe('ANA');
  fireEvent.click(campo());
  expect(nomes()).toHaveLength(3);
  fireEvent.change(campo(), { target: { value: 'joao' } });
  expect(nomes()).toEqual(['JOÃOCódigo 12, Comprador']);
  fireEvent.change(campo(), { target: { value: 'jo' } });
  expect(nomes()).toHaveLength(2);
  fireEvent.keyDown(campo(), { key: 'ArrowDown' });
  fireEvent.keyDown(campo(), { key: 'Enter' });
  expect(mudou).toHaveBeenLastCalledWith(30);
  expect(campo().value).toBe('JOANA');
  expect(nomes()).toEqual([]);
});

it('sair sem escolher volta ao que estava; limpar tira', () => {
  const mudou = vi.fn();
  render(<Tela aoMudar={mudou} />);
  fireEvent.change(campo(), { target: { value: 'zzz' } });
  expect(screen.getByText('Nenhum resultado.')).toBeTruthy();
  fireEvent.blur(campo());
  expect(campo().value).toBe('ANA');
  expect(mudou).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Limpar Pessoa' }));
  expect(mudou).toHaveBeenCalledWith(null);
  expect(campo().value).toBe('');
});

it('como filtro, o texto digitado fica e Enter não escolhe ninguém', () => {
  render(<Tela livre />);
  fireEvent.change(campo(), { target: { value: 'jo' } });
  fireEvent.keyDown(campo(), { key: 'Enter' });
  fireEvent.blur(campo());
  expect(campo().value).toBe('jo');
  fireEvent.click(campo());
  fireEvent.click(screen.getByRole('option', { name: /JOANA/ }));
  expect(campo().value).toBe('JOANA');
});
