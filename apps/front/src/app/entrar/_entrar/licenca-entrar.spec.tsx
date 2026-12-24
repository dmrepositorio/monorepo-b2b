// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MarcaProvider } from '@/features/marca/marca-provider';
import { CardAuth } from './card-auth';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/entrar',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/features/auth/actions', () => ({ login: vi.fn() }));

const abrir = (recursos: Record<string, boolean>, aba: 'entrar' | 'criar' = 'entrar') =>
  render(
    <MarcaProvider logoUrl={null} recursos={recursos}>
      <CardAuth abaInicial={aba} />
    </MarcaProvider>,
  );

describe('entrada conforme a licença', () => {
  afterEach(cleanup);

  it('B2B completo: cliente entra com CNPJ, cria conta e o vendedor marca a opção', () => {
    abrir({});
    expect(screen.getByLabelText('CNPJ')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Criar conta' })).toBeTruthy();
    expect(screen.getByText('Sou vendedor(a)')).toBeTruthy();
  });

  it('só portal do vendedor: e-mail direto e sem criar conta, mesmo com ?aba=criar', () => {
    abrir({ acesso_cliente: false }, 'criar');
    expect(screen.getByLabelText('E-mail')).toBeTruthy();
    expect(screen.queryByLabelText('CNPJ')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Criar conta' })).toBeNull();
    expect(screen.queryByText('Sou vendedor(a)')).toBeNull();
    expect(screen.getByRole('link', { name: 'Esqueci a senha' }).getAttribute('href')).toBe(
      '/entrar/senha-vendedor',
    );
  });

  it('sem acesso do vendedor, a opção some', () => {
    abrir({ acesso_vendedor: false });
    expect(screen.queryByText('Sou vendedor(a)')).toBeNull();
  });
});
