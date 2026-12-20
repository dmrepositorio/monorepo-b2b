import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UsuarioSessao } from '@/lib/api/types';
import { projetarSessaoPublica } from './session-publica';
import { SessionProvider, useSessionDetalhe } from './session-provider';
import { CartProvider } from '@/features/cart/cart-provider';
import { Header } from '@/components/layout/Header';
import { PromoBar } from '@/components/layout/PromoBar';
import { DadosPerfilVendedor } from '@/app/(loja)/vendedor/perfil/conta';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock('@/features/auth/actions', () => ({
  logout: vi.fn(),
  atenderCliente: vi.fn(),
  pararAtendimento: vi.fn(),
}));

const apiClientMock = vi.fn();
vi.mock('@/lib/api/client', () => ({
  apiClient: (...args: unknown[]) => apiClientMock(...args),
}));

/** Dados estritamente fictícios para validar ausência de PII no HTML. */
function criarSessaoFicticia(perfilValor: 'C' | 'V' = 'C'): UsuarioSessao {
  return {
    codusu: 778899,
    nomeusu: perfilValor === 'V' ? 'VENDEDOR_DEMO' : 'EMPRESA_DEMO',
    nomeusucplt: perfilValor === 'V' ? 'Maria Ficticia' : 'Oficina Ficticia Ltda',
    email: 'usuario.ficticio@exemplo.invalid',
    codvend: 4242,
    perfil: {
      perfil_desc: perfilValor === 'V' ? 'Vendedor Interno' : 'Cliente B2B',
      perfil_valor: perfilValor,
    },
    perfil_acesso: 'PERFIL_RESTRITO_TESTE',
    permissoes: ['pedidos.criar', 'clientes.ver', 'clientes.editar', 'orcamento.agente.usar'],
    empresa: {
      codemp: 99,
      codtabcalc: 88,
      cgc: '98765432000188',
      nomefantasia: 'Distribuidora Exemplo Filial',
      razaosocial: 'Distribuidora Exemplo S/A',
    },
    customer: {
      codparc: 987654,
      nomeparc: 'Oficina Ficticia Ltda',
      razaosocial: 'Oficina Ficticia Auto Pecas Ltda',
      cgc_cpf: '12345678000199',
      email: 'cliente.ficticio@exemplo.invalid',
      telefone: '62999887766',
      tippessoa: 'J',
      identinscestad: '109988776',
      ativo: true,
      cliente: true,
      fornecedor: false,
      codvend: 4242,
      codtab: 515,
      codreg: 616,
      endereco: {
        cep: '74000123',
        codcid: 332211,
        codend: 551122,
        codbai: 443322,
        numend: '999B',
        complemento: 'SALA 404 FICTICIA',
      },
      situacao: {
        situacao: 'BLOQUEIO_TESTE',
        bloqueado: true,
        credito: 4321.99,
        cidade_uf: 'CIDADEFICTICIA/ZZ',
      },
    },
  };
}

const VALORES_PROIBIDOS_NO_HTML = [
  'usuario.ficticio@exemplo.invalid',
  'cliente.ficticio@exemplo.invalid',
  '12345678000199',
  '12.345.678/0001-99',
  '98765432000188',
  '62999887766',
  '987654',
  '551122',
  '443322',
  '332211',
  '74000123',
  '999B',
  'SALA 404 FICTICIA',
  '109988776',
  'pedidos.criar',
  'clientes.editar',
  'orcamento.agente.usar',
  'PERFIL_RESTRITO_TESTE',
  'BLOQUEIO_TESTE',
  '4321.99',
  'CIDADEFICTICIA',
  '778899',
  '4242',
];

describe('PII fora do HTML autenticado (B2B-22)', () => {
  afterEach(() => {
    cleanup();
    apiClientMock.mockReset();
  });

  it.each(['C', 'V'] as const)(
    'remove e-mail, cgc_cpf, telefone, códigos de endereço, codparc e permissões do HTML e do payload serializado (perfil=%s)',
    (perfilValor) => {
      const sessaoCompleta = criarSessaoFicticia(perfilValor);
      const initialSessao = projetarSessaoPublica(sessaoCompleta);

      // Simula a serialização de props que o Next.js App Router embute no HTML
      // via script inline do RSC payload (`self.__next_f.push(...)`).
      const payloadSerializado = JSON.stringify({ initialSessao });

      const html = renderToStaticMarkup(
        <html lang="pt-BR">
          <body>
            <SessionProvider initialSessao={initialSessao}>
              <CartProvider>
                <PromoBar aviso="" />
                <Header />
              </CartProvider>
            </SessionProvider>
            <script>{`self.__next_f.push([1,${JSON.stringify(payloadSerializado)}])`}</script>
          </body>
        </html>,
      );

      // UI autenticada continua renderizando o nome mínimo esperado no 1º render.
      expect(html).toContain(
        perfilValor === 'V' ? 'Maria Ficticia' : 'Oficina Ficticia Ltda',
      );
      expect(html).toContain('aria-label="Minha conta"');

      // Nenhum dado pessoal, código de endereço, codparc ou lista de permissões
      // pode aparecer no HTML nem no script inline serializado.
      for (const sensivel of VALORES_PROIBIDOS_NO_HTML) {
        expect(html).not.toContain(sensivel);
      }

      // Garante também ausência das chaves sensíveis no objeto projetado.
      expect(payloadSerializado).not.toContain('"email"');
      expect(payloadSerializado).not.toContain('"cgc_cpf"');
      expect(payloadSerializado).not.toContain('"telefone"');
      expect(payloadSerializado).not.toContain('"endereco"');
      expect(payloadSerializado).not.toContain('"codend"');
      expect(payloadSerializado).not.toContain('"codbai"');
      expect(payloadSerializado).not.toContain('"codcid"');
      expect(payloadSerializado).not.toContain('"codparc"');
      expect(payloadSerializado).not.toContain('"permissoes"');
      expect(payloadSerializado).not.toContain('"situacao"');
    },
  );

  it('retorna null na projeção quando não há sessão', () => {
    expect(projetarSessaoPublica(null)).toBeNull();
    expect(projetarSessaoPublica(undefined)).toBeNull();
  });

  it('carrega dados completos sob demanda via GET /gateway/sessao sem embutir no HTML inicial', async () => {
    const sessaoCompleta = criarSessaoFicticia('V');
    const initialSessao = projetarSessaoPublica(sessaoCompleta);
    apiClientMock.mockResolvedValueOnce(sessaoCompleta);

    function ConsumidorSobDemanda() {
      const { detalhe, carregando, erro } = useSessionDetalhe(true);
      if (carregando) return <p>carregando</p>;
      if (erro) return <p role="alert">{erro}</p>;
      return (
        <div>
          <span data-testid="email">{detalhe?.email}</span>
          <span data-testid="codparc">{detalhe?.customer?.codparc}</span>
        </div>
      );
    }

    render(
      <SessionProvider initialSessao={initialSessao}>
        <ConsumidorSobDemanda />
      </SessionProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('email').textContent).toBe('usuario.ficticio@exemplo.invalid');
      expect(screen.getByTestId('codparc').textContent).toBe('987654');
    });
    expect(apiClientMock).toHaveBeenCalledWith('/gateway/sessao');
  });

  it('propaga falha de rede como erro explícito ao carregar detalhes sob demanda', async () => {
    const sessaoCompleta = criarSessaoFicticia('C');
    const initialSessao = projetarSessaoPublica(sessaoCompleta);
    apiClientMock.mockRejectedValueOnce(new Error('API indisponível'));

    function ConsumidorComErro() {
      const { detalhe, carregando, erro } = useSessionDetalhe(true);
      if (carregando) return <p>carregando</p>;
      if (erro) return <p role="alert">{erro}</p>;
      return <p>{detalhe ? 'ok' : 'vazio'}</p>;
    }

    render(
      <SessionProvider initialSessao={initialSessao}>
        <ConsumidorComErro />
      </SessionProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('API indisponível');
    });
  });

  it('não embute o e-mail do vendedor no HTML SSR de /vendedor/perfil e carrega sob demanda', async () => {
    const sessaoCompleta = criarSessaoFicticia('V');
    const initialSessao = projetarSessaoPublica(sessaoCompleta);

    const htmlPerfil = renderToStaticMarkup(
      <SessionProvider initialSessao={initialSessao}>
        <DadosPerfilVendedor
          nomeusu={sessaoCompleta.nomeusu}
          nomeusucplt={sessaoCompleta.nomeusucplt}
          codvend={sessaoCompleta.codvend}
          empresa={sessaoCompleta.empresa.nomefantasia}
        />
      </SessionProvider>,
    );

    expect(htmlPerfil).not.toContain('usuario.ficticio@exemplo.invalid');
    expect(htmlPerfil).toContain('Carregando…');

    apiClientMock.mockResolvedValueOnce(sessaoCompleta);
    render(
      <SessionProvider initialSessao={initialSessao}>
        <DadosPerfilVendedor
          nomeusu={sessaoCompleta.nomeusu}
          nomeusucplt={sessaoCompleta.nomeusucplt}
          codvend={sessaoCompleta.codvend}
          empresa={sessaoCompleta.empresa.nomefantasia}
        />
      </SessionProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('usuario.ficticio@exemplo.invalid')).toBeTruthy();
    });
  });
});
