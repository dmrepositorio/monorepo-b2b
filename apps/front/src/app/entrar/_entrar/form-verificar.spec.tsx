// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FormCriar } from './form-criar';
import { FormVerificar } from './form-verificar';
import {
  limparAvisoVerificacao,
  MENSAGEM_VERIFICACAO_D1,
  salvarAvisoVerificacao,
} from './verificacao-aviso';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => '/entrar/verificar',
  useSearchParams: () => new URLSearchParams(),
}));

const CNPJ_FICTICIO = '12345678000199';
const CEP_FICTICIO = '74000000';
const TEXTO_D1_EXATO =
  'Enviamos um e-mail para o endereço cadastrado desse CNPJ, com o código ou com o que precisa ser corrigido. Se não receber em alguns minutos, fale com o seu vendedor.';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function preencherCadastroCompleto() {
  fireEvent.change(screen.getByLabelText('CNPJ'), {
    target: { value: CNPJ_FICTICIO },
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
    target: { value: CEP_FICTICIO },
  });
  await waitFor(() => {
    expect((screen.getByLabelText('Endereço') as HTMLInputElement).value).toBe(
      'Rua Ficticia',
    );
  });
  fireEvent.click(screen.getByRole('checkbox'));
}

describe('FormVerificar — texto D1, orientação do vendedor e 429 (B2B-34)', () => {
  afterEach(() => {
    cleanup();
    limparAvisoVerificacao();
    vi.restoreAllMocks();
    pushMock.mockReset();
  });

  it('constante D1 corresponde exatamente ao texto decidido pelo CTO', () => {
    expect(MENSAGEM_VERIFICACAO_D1).toBe(TEXTO_D1_EXATO);
  });

  it('após POST /user, /entrar/verificar exibe exatamente o texto D1 recebido em detalhes e a orientação fixa sem telefone inventado', async () => {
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
          data: { detalhes: TEXTO_D1_EXATO },
        });
      }
      return jsonResponse({ status: 'error', error: 'Rota inesperada' }, 500);
    });

    const { unmount } = render(<FormCriar />);
    await preencherCadastroCompleto();
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta PJ' }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(
        `/entrar/verificar?cnpj=${CNPJ_FICTICIO}`,
      );
    });

    unmount();

    const { container } = render(<FormVerificar cnpjInicial={CNPJ_FICTICIO} />);

    expect(await screen.findByText(TEXTO_D1_EXATO)).toBeTruthy();
    expect(
      screen.getByText(
        /Confira o e-mail cadastrado desse CNPJ e digite o código de 6 dígitos recebido\..*Se não receber em alguns minutos, fale com o seu vendedor\./i,
      ),
    ).toBeTruthy();

    // Sem telefone inventado (nenhum DDD/0800/WhatsApp inventado no texto da tela).
    expect(container.textContent).not.toMatch(/\(\d{2}\)|\b0800\b|\d{4,5}-\d{4}/);
  });

  it('usa fallback para a constante D1 quando POST /user devolve detalhes vazio', async () => {
    salvarAvisoVerificacao(CNPJ_FICTICIO, '');

    render(<FormVerificar cnpjInicial={CNPJ_FICTICIO} />);

    expect(await screen.findByText(TEXTO_D1_EXATO)).toBeTruthy();
  });

  it('em acesso direto a /entrar/verificar, exibe a orientação fixa de e-mail e vendedor sem telefone inventado', () => {
    const { container } = render(<FormVerificar cnpjInicial={CNPJ_FICTICIO} />);

    expect(
      screen.getByText(
        /Confira o e-mail cadastrado desse CNPJ e digite o código de 6 dígitos recebido\..*Zeros à esquerda contam\..*Se não receber em alguns minutos, fale com o seu vendedor\./i,
      ),
    ).toBeTruthy();
    expect(container.textContent).not.toMatch(/\(\d{2}\)|\b0800\b|\d{4,5}-\d{4}/);
  });

  it('erro no Reenviar código não remove o texto D1 nem a orientação do vendedor', async () => {
    salvarAvisoVerificacao(CNPJ_FICTICIO, TEXTO_D1_EXATO);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === `/api/user/regenerate/${CNPJ_FICTICIO}`) {
        return jsonResponse(
          { status: 'bad_request', show: true, error: 'Usuário não encontrado' },
          400,
        );
      }
      return jsonResponse({ status: 'error', error: 'Rota inesperada' }, 500);
    });

    render(<FormVerificar cnpjInicial={CNPJ_FICTICIO} />);
    expect(await screen.findByText(TEXTO_D1_EXATO)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Reenviar código' }));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Usuário não encontrado',
    );
    expect(screen.getByText(TEXTO_D1_EXATO)).toBeTruthy();
    expect(
      screen.getByText(/Se não receber em alguns minutos, fale com o seu vendedor\./i, {
        selector: 'p.text-muted',
      }),
    ).toBeTruthy();
  });

  it('resposta 200 uniforme do Reenviar código mantém a orientação do vendedor', async () => {
    salvarAvisoVerificacao(CNPJ_FICTICIO, TEXTO_D1_EXATO);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === `/api/user/regenerate/${CNPJ_FICTICIO}`) {
        return jsonResponse({
          status: 'success',
          data: { detalhes: TEXTO_D1_EXATO },
        });
      }
      return jsonResponse({ status: 'error', error: 'Rota inesperada' }, 500);
    });

    render(<FormVerificar cnpjInicial={CNPJ_FICTICIO} />);
    expect(await screen.findByText(TEXTO_D1_EXATO)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Reenviar código' }));

    await waitFor(() => {
      expect(screen.getAllByText(TEXTO_D1_EXATO).length).toBeGreaterThanOrEqual(2);
    });
    expect(
      screen.getByText(/Confira o e-mail cadastrado desse CNPJ/i),
    ).toBeTruthy();
  });

  it('exibe mensagem clara da API em 429 no Reenviar código, sem ThrottlerException e mantendo a orientação', async () => {
    const mensagem429 = 'Muitas tentativas. Aguarde um momento e tente novamente.';
    salvarAvisoVerificacao(CNPJ_FICTICIO, TEXTO_D1_EXATO);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === `/api/user/regenerate/${CNPJ_FICTICIO}`) {
        return jsonResponse(
          {
            status: 'exception',
            trace_id: 'trace-429-regenerate',
            show: true,
            error: mensagem429,
          },
          429,
        );
      }
      return jsonResponse({ status: 'error', error: 'Rota inesperada' }, 500);
    });

    render(<FormVerificar cnpjInicial={CNPJ_FICTICIO} />);
    expect(await screen.findByText(TEXTO_D1_EXATO)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Reenviar código' }));

    expect(await screen.findByText(mensagem429)).toBeTruthy();
    expect(screen.queryByText(/ThrottlerException/i)).toBeNull();
    expect(screen.getByText(TEXTO_D1_EXATO)).toBeTruthy();
    expect(
      screen.getByText(/Confira o e-mail cadastrado desse CNPJ/i),
    ).toBeTruthy();
  });

  it('nunca exibe texto cru de ThrottlerException em 429 na verificação do código', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/user/verify') {
        return jsonResponse(
          {
            status: 'exception',
            show: true,
            error: 'ThrottlerException: Too Many Requests',
          },
          429,
        );
      }
      return jsonResponse({ status: 'error', error: 'Rota inesperada' }, 500);
    });

    render(<FormVerificar cnpjInicial={CNPJ_FICTICIO} />);

    fireEvent.change(screen.getByLabelText('Código'), {
      target: { value: '048213' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));

    expect(
      await screen.findByText(
        'Muitas tentativas. Aguarde um momento e tente novamente.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/ThrottlerException/i)).toBeNull();
    expect(
      screen.getByText(/Se não receber em alguns minutos, fale com o seu vendedor\./i),
    ).toBeTruthy();
  });
});
