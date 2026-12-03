// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CardAuth } from './card-auth';
import { FormCriar } from './form-criar';
import {
  lerAvisoVerificacao,
  limparAvisoVerificacao,
  MENSAGEM_VERIFICACAO_D1,
} from './verificacao-aviso';

const pushMock = vi.fn();
const replaceMock = vi.fn();
const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    refresh: refreshMock,
  }),
  usePathname: () => '/entrar',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/features/auth/actions', () => ({
  login: vi.fn(),
}));

const CNPJ_FICTICIO = '12345678000199';
const CNPJ_FICTICIO_MASCARADO = '12.345.678/0001-99';
const CEP_FICTICIO = '74000000';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function preencherFormularioCompleto() {
  fireEvent.change(screen.getByLabelText('CNPJ'), {
    target: { value: CNPJ_FICTICIO },
  });
  fireEvent.change(screen.getByLabelText('Razão social'), {
    target: { value: 'Oficina Ficticia Ltda' },
  });
  fireEvent.change(screen.getByLabelText('E-mail'), {
    target: { value: 'contato.ficticio@exemplo.invalid' },
  });
  fireEvent.change(screen.getByLabelText('WhatsApp'), {
    target: { value: '62999887766' },
  });
  fireEvent.change(screen.getByLabelText('Senha'), {
    target: { value: 'SenhaForte123' },
  });
  fireEvent.change(screen.getByLabelText('CEP'), {
    target: { value: CEP_FICTICIO },
  });
  await waitFor(() => {
    expect((screen.getByLabelText('Endereço') as HTMLInputElement).value).toBe(
      'Rua Ficticia',
    );
  });
  fireEvent.click(screen.getByRole('checkbox'));
}

describe('FormCriar — cadastro PJ sem consulta a /user/exists (B2B-30)', () => {
  afterEach(() => {
    cleanup();
    limparAvisoVerificacao();
    vi.restoreAllMocks();
    pushMock.mockReset();
    replaceMock.mockReset();
    refreshMock.mockReset();
  });

  it('digitar um CNPJ de 14 dígitos aplica a máscara e não chama /user/exists', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    render(<FormCriar />);

    const inputCnpj = screen.getByLabelText('CNPJ') as HTMLInputElement;
    fireEvent.change(inputCnpj, { target: { value: CNPJ_FICTICIO } });

    expect(inputCnpj.value).toBe(CNPJ_FICTICIO_MASCARADO);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.queryByText(/Conferindo o CNPJ/i)).toBeNull();
    expect(screen.queryByText(/Não foi possível conferir o CNPJ agora/i)).toBeNull();
    expect(screen.queryByText(/CNPJ já cadastrado/i)).toBeNull();
  });

  it('mantém a validação de 14 dígitos no envio sem consultar /user/exists', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    render(<FormCriar />);

    fireEvent.change(screen.getByLabelText('CNPJ'), {
      target: { value: '12345678' },
    });
    fireEvent.change(screen.getByLabelText('Razão social'), {
      target: { value: 'Oficina Ficticia Ltda' },
    });
    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: 'contato.ficticio@exemplo.invalid' },
    });
    fireEvent.change(screen.getByLabelText('Senha'), {
      target: { value: 'SenhaForte123' },
    });
    fireEvent.change(screen.getByLabelText('CEP'), {
      target: { value: '7400' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.submit(screen.getByRole('button', { name: 'Criar conta PJ' }).closest('form')!);

    expect(await screen.findByText('CNPJ deve ter 14 dígitos')).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('com /user/exists respondendo 401, não exibe erro de conferência e o envio chama POST /user', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('/user/exists')) {
          return jsonResponse(
            { status: 'error', error: 'Não autorizado' },
            401,
          );
        }
        if (url.includes(`/customers/cep/${CEP_FICTICIO}`)) {
          return jsonResponse({
            status: 'success',
            data: {
              cep: CEP_FICTICIO,
              logradouro: 'Rua Ficticia',
              bairro: 'Centro',
              cidade: 'Goiania',
              uf: 'GO',
            },
          });
        }
        if (url === '/api/user') {
          return jsonResponse({
            status: 'success',
            data: { detalhes: 'Código enviado' },
          });
        }
        return jsonResponse({ status: 'error', error: 'Rota inesperada' }, 500);
      });

    render(<FormCriar />);

    await preencherFormularioCompleto();

    expect(screen.queryByText(/Não foi possível conferir o CNPJ agora/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Criar conta PJ' }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(
        `/entrar/verificar?cnpj=${CNPJ_FICTICIO}`,
      );
    });

    const urlsChamadas = fetchSpy.mock.calls.map(([url]) => String(url));
    expect(urlsChamadas.some((u) => u.includes('/user/exists'))).toBe(false);

    const chamadaPost = fetchSpy.mock.calls.find(([url]) => String(url) === '/api/user');
    expect(chamadaPost).toBeDefined();
    expect(chamadaPost?.[1]?.method).toBe('POST');
    const body = JSON.parse(String(chamadaPost?.[1]?.body));
    expect(body.cgc_cpf).toBe(CNPJ_FICTICIO);
    expect(screen.queryByText(/Não foi possível conferir o CNPJ agora/i)).toBeNull();
  });

  it('quando POST /user devolve erro de conta existente, exibe a mensagem da API e mantém acessível a saída para login', async () => {
    const mensagemApi = 'Usuário já cadastrado';
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('/user/exists')) {
          return jsonResponse(
            { status: 'error', error: 'Não autorizado' },
            401,
          );
        }
        if (url.includes(`/customers/cep/${CEP_FICTICIO}`)) {
          return jsonResponse({
            status: 'success',
            data: {
              cep: CEP_FICTICIO,
              logradouro: 'Rua Ficticia',
              bairro: 'Centro',
              cidade: 'Goiania',
              uf: 'GO',
            },
          });
        }
        if (url === '/api/user') {
          return jsonResponse(
            { status: 'error', error: mensagemApi },
            400,
          );
        }
        return jsonResponse({ status: 'error', error: 'Rota inesperada' }, 500);
      });

    render(<CardAuth abaInicial="criar" />);

    await preencherFormularioCompleto();
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta PJ' }));

    expect(await screen.findByText(mensagemApi)).toBeTruthy();
    expect(screen.queryByText(/Não foi possível conferir o CNPJ agora/i)).toBeNull();
    expect(pushMock).not.toHaveBeenCalled();

    const urlsChamadas = fetchSpy.mock.calls.map(([url]) => String(url));
    expect(urlsChamadas.some((u) => u.includes('/user/exists'))).toBe(false);

    // A saída para login na tela /entrar continua acessível pela aba "Entrar".
    const abaEntrar = screen.getByRole('button', { name: 'Entrar' });
    expect(abaEntrar).toBeTruthy();
    fireEvent.click(abaEntrar);

    expect(replaceMock).toHaveBeenCalledWith('/entrar', { scroll: false });
    expect(await screen.findByText('Esqueci a senha')).toBeTruthy();
  });

  it('salva o texto D1 retornado em detalhes do POST /user para /entrar/verificar (B2B-34)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes(`/customers/cep/${CEP_FICTICIO}`)) {
        return jsonResponse({
          status: 'success',
          data: {
            cep: CEP_FICTICIO,
            logradouro: 'Rua Ficticia',
            bairro: 'Centro',
            cidade: 'Goiania',
            uf: 'GO',
          },
        });
      }
      if (url === '/api/user') {
        return jsonResponse({
          status: 'success',
          data: { detalhes: MENSAGEM_VERIFICACAO_D1 },
        });
      }
      return jsonResponse({ status: 'error', error: 'Rota inesperada' }, 500);
    });

    render(<FormCriar />);
    await preencherFormularioCompleto();
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta PJ' }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(
        `/entrar/verificar?cnpj=${CNPJ_FICTICIO}`,
      );
    });

    expect(lerAvisoVerificacao(CNPJ_FICTICIO)).toBe(MENSAGEM_VERIFICACAO_D1);
  });

  it('exibe mensagem clara em 429 no POST /user sem texto cru de ThrottlerException (B2B-34)', async () => {
    const mensagem429 = 'Muitas tentativas. Aguarde um momento e tente novamente.';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes(`/customers/cep/${CEP_FICTICIO}`)) {
        return jsonResponse({
          status: 'success',
          data: {
            cep: CEP_FICTICIO,
            logradouro: 'Rua Ficticia',
            bairro: 'Centro',
            cidade: 'Goiania',
            uf: 'GO',
          },
        });
      }
      if (url === '/api/user') {
        return jsonResponse(
          {
            status: 'exception',
            trace_id: 'trace-429-cadastro',
            show: true,
            error: mensagem429,
          },
          429,
        );
      }
      return jsonResponse({ status: 'error', error: 'Rota inesperada' }, 500);
    });

    render(<FormCriar />);
    await preencherFormularioCompleto();
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta PJ' }));

    expect(await screen.findByText(mensagem429)).toBeTruthy();
    expect(screen.queryByText(/ThrottlerException/i)).toBeNull();
    expect(pushMock).not.toHaveBeenCalled();
  });
});
