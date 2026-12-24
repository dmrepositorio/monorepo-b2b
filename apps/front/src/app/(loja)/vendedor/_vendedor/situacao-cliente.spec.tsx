import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { SituacaoCliente } from './situacao-cliente';

afterEach(cleanup);

const base = { situacao: 'NORMAL', bloqueado: false, cidade_uf: null };

it('crédito não lido aparece como não disponível, nunca como zero', () => {
  render(<SituacaoCliente situacao={{ ...base, credito: null }} />);
  expect(screen.getByText('não disponível')).toBeTruthy();
  expect(screen.queryByText(/0,00/)).toBeNull();
});

it('crédito zero lido aparece como zero', () => {
  render(<SituacaoCliente situacao={{ ...base, credito: 0 }} />);
  expect(screen.getByText(/0,00/)).toBeTruthy();
});
