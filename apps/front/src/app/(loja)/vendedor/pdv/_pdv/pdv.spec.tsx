// @vitest-environment jsdom
import React, { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { UsuarioSessao } from '@/lib/api/types';
import { SessionProvider } from '@/features/auth/session-provider';
import { projetarSessaoPublica } from '@/features/auth/session-publica';
import { Pdv } from './pdv';

const apiClientMock = vi.fn();

vi.mock('@/lib/api/client', () => ({
  apiClient: (...args: unknown[]) => apiClientMock(...args),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock('@/features/auth/actions', () => ({
  pararAtendimento: vi.fn(),
}));

vi.mock('@/features/cart/cart-provider', () => ({
  useCart: () => ({
    clear: vi.fn(),
    count: 0,
    itens: [],
    subtotal: 0,
  }),
}));

vi.mock('@/lib/orcamento-pdf', () => ({
  compartilharOuBaixarOrcamento: vi.fn(),
}));

let montagensCliente = 0;
let montagensProdutos = 0;
let montagensPedido = 0;

vi.mock('./cliente', () => ({
  ClientePdv: ({ cliente }: { cliente: { nomeparc?: string | null } | null }) => {
    useEffect(() => {
      montagensCliente += 1;
    }, []);
    return <div data-testid="cliente-pdv">{cliente?.nomeparc ?? 'sem-cliente'}</div>;
  },
}));

vi.mock('./produtos', () => ({
  ProdutosPdv: () => {
    const [busca, setBusca] = useState('');
    useEffect(() => {
      montagensProdutos += 1;
    }, []);
    return (
      <input
        aria-label="Busca PDV"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
      />
    );
  },
}));

vi.mock('./pedido', () => ({
  PedidoPdv: () => {
    const [obs, setObs] = useState('');
    useEffect(() => {
      montagensPedido += 1;
    }, []);
    return (
      <textarea
        aria-label="Observação PDV"
        value={obs}
        onChange={(e) => setObs(e.target.value)}
      />
    );
  },
}));

function criarSessaoVendedor(codparc: number, nomeparc: string): UsuarioSessao {
  return {
    codusu: 100,
    nomeusu: 'VENDEDOR_PDV',
    nomeusucplt: 'Vendedor Teste',
    email: 'vendedor@exemplo.invalid',
    codvend: 77,
    perfil: { perfil_desc: 'Vendedor', perfil_valor: 'V' },
    empresa: {
      codemp: 1,
      cgc: '00000000000191',
      nomefantasia: 'Matriz',
      razaosocial: 'Distribuidora Exemplo',
    },
    customer: {
      codparc,
      nomeparc,
      razaosocial: nomeparc,
      cgc_cpf: '12345678000199',
      email: null,
      telefone: null,
      codvend: 77,
      codtab: 1,
    },
  };
}

describe('Pdv — recarga da sessão sem desmontar filhos (B2B-22)', () => {
  afterEach(() => {
    cleanup();
    apiClientMock.mockReset();
    montagensCliente = 0;
    montagensProdutos = 0;
    montagensPedido = 0;
  });

  it('mostra carregando apenas na 1ª carga e mantém ClientePdv, ProdutosPdv e PedidoPdv montados na recarga', async () => {
    const sessao1 = criarSessaoVendedor(101, 'Oficina Alfa');
    const sessao2 = criarSessaoVendedor(202, 'Oficina Beta');

    let resolverSegundaCarga!: (valor: UsuarioSessao) => void;
    const promessaSegundaCarga = new Promise<UsuarioSessao>((resolve) => {
      resolverSegundaCarga = resolve;
    });

    apiClientMock
      .mockResolvedValueOnce(sessao1)
      .mockReturnValueOnce(promessaSegundaCarga);

    const { rerender } = render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao1)}>
        <Pdv />
      </SessionProvider>,
    );

    // 1ª carga (sem detalhe ainda): mostra carregamento inicial
    expect(screen.getByText('Carregando dados do atendimento…')).toBeTruthy();
    expect(screen.queryByTestId('cliente-pdv')).toBeNull();

    // Após 1ª carga: os três componentes montam uma única vez
    await waitFor(() => {
      expect(screen.getByTestId('cliente-pdv').textContent).toBe('Oficina Alfa');
    });
    expect(montagensCliente).toBe(1);
    expect(montagensProdutos).toBe(1);
    expect(montagensPedido).toBe(1);

    // Usuário digita busca e observação
    const inputBusca = screen.getByLabelText('Busca PDV') as HTMLInputElement;
    const textareaObs = screen.getByLabelText('Observação PDV') as HTMLTextAreaElement;
    fireEvent.change(inputBusca, { target: { value: 'filtro de óleo' } });
    fireEvent.change(textareaObs, { target: { value: 'entregar pela manhã' } });

    // Simula router.refresh() entregando nova initialSessao (dispara recarga de /gateway/sessao)
    rerender(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao2)}>
        <Pdv />
      </SessionProvider>,
    );

    // Durante a recarga: indicador discreto aparece, mas os três filhos NÃO desmontam
    expect(await screen.findByText('Atualizando dados do atendimento…')).toBeTruthy();
    expect(screen.queryByText('Carregando dados do atendimento…')).toBeNull();
    expect(screen.getByTestId('cliente-pdv')).toBeTruthy();
    expect((screen.getByLabelText('Busca PDV') as HTMLInputElement).value).toBe('filtro de óleo');
    expect((screen.getByLabelText('Observação PDV') as HTMLTextAreaElement).value).toBe(
      'entregar pela manhã',
    );
    expect(montagensCliente).toBe(1);
    expect(montagensProdutos).toBe(1);
    expect(montagensPedido).toBe(1);

    // Ao finalizar a recarga: atualiza o cliente mantendo os três montados (zero remontagens)
    resolverSegundaCarga(sessao2);

    await waitFor(() => {
      expect(screen.getByTestId('cliente-pdv').textContent).toBe('Oficina Beta');
      expect(screen.queryByText('Atualizando dados do atendimento…')).toBeNull();
    });
    expect((screen.getByLabelText('Busca PDV') as HTMLInputElement).value).toBe('filtro de óleo');
    expect((screen.getByLabelText('Observação PDV') as HTMLTextAreaElement).value).toBe(
      'entregar pela manhã',
    );
    expect(montagensCliente).toBe(1);
    expect(montagensProdutos).toBe(1);
    expect(montagensPedido).toBe(1);
  });

  it('exibe erro explícito com opção de tentar novamente quando a 1ª carga falha', async () => {
    const sessao1 = criarSessaoVendedor(101, 'Oficina Alfa');
    apiClientMock.mockRejectedValueOnce(new Error('Falha ao consultar sessão'));

    render(
      <SessionProvider initialSessao={projetarSessaoPublica(sessao1)}>
        <Pdv />
      </SessionProvider>,
    );

    expect(await screen.findByText('Falha ao consultar sessão')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
  });
});
