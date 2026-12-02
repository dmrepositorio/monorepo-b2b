import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsPage from './SettingsPage';
import * as api from '../../lib/api';

function renderSettings() {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={qc}>
      <SettingsPage />
    </QueryClientProvider>,
  );
}

const CONFIG_MP_MOCK: api.MercadoPagoConfig = {
  access_token_configurado: true,
  access_token_final: '…4321',
  access_token_origem: 'painel',
  public_key: 'APP_USR-public-key-teste',
  public_key_origem: 'painel',
  webhook_secret_configurado: true,
  webhook_secret_final: '…8765',
  webhook_secret_origem: 'painel',
  codtipvenda_cartao: 101,
  codtipvenda_pix: 102,
  codtipvenda_boleto: null,
  meios_disponiveis: {
    cartao: true,
    pix: true,
    boleto: false,
  },
};

describe('mercadoPagoWebhookUrl', () => {
  it('monta /api/webhooks/mercadopago a partir da base da API sem inventar host', () => {
    expect(
      api.mercadoPagoWebhookUrl('https://api-b2b.exemplo.com/api'),
    ).toBe('https://api-b2b.exemplo.com/api/webhooks/mercadopago');

    expect(
      api.mercadoPagoWebhookUrl('https://api-b2b.exemplo.com/'),
    ).toBe('https://api-b2b.exemplo.com/api/webhooks/mercadopago');

    expect(
      api.mercadoPagoWebhookUrl('/api', 'https://painel.exemplo.com'),
    ).toBe('https://painel.exemplo.com/api/webhooks/mercadopago');
  });
});

describe('SettingsPage — seção Mercado Pago', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getSettings').mockResolvedValue({
      logo: null,
      logo_rodape: null,
      logo_rodape_efetivo: null,
      cabecalho_orcamento: null,
      favicon: null,
    });
    vi.spyOn(api, 'getSettingsTexts').mockResolvedValue({
      contato: [],
      sociais: [],
    });
    vi.spyOn(api, 'getMercadoPagoConfig').mockResolvedValue(CONFIG_MP_MOCK);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('nunca exibe segredos em claro, mostra indicador configurado e monta URL do webhook', async () => {
    renderSettings();

    fireEvent.click(screen.getByRole('button', { name: 'Mercado Pago' }));

    await waitFor(() => {
      expect(screen.getByDisplayValue('APP_USR-public-key-teste')).toBeTruthy();
    });

    const inputToken = screen.getByLabelText(/Access Token/i) as HTMLInputElement;
    const inputWebhookSecret = screen.getByLabelText(/Segredo do webhook/i) as HTMLInputElement;

    // Segredos nunca entram no value dos inputs e usam type="password"
    expect(inputToken.type).toBe('password');
    expect(inputToken.value).toBe('');
    expect(inputToken.placeholder).toContain('Configurado (…4321)');

    expect(inputWebhookSecret.type).toBe('password');
    expect(inputWebhookSecret.value).toBe('');
    expect(inputWebhookSecret.placeholder).toContain('Configurado (…8765)');

    // 3 campos numéricos de CODTIPVENDA com ajuda "vazio = meio desligado"
    const inputCartao = screen.getByLabelText(/CODTIPVENDA — Cartão/i) as HTMLInputElement;
    const inputPix = screen.getByLabelText(/CODTIPVENDA — Pix/i) as HTMLInputElement;
    const inputBoleto = screen.getByLabelText(/CODTIPVENDA — Boleto/i) as HTMLInputElement;
    expect(inputCartao.value).toBe('101');
    expect(inputPix.value).toBe('102');
    expect(inputBoleto.value).toBe('');
    expect(screen.getAllByText(/vazio = meio desligado/i).length).toBeGreaterThanOrEqual(3);

    // URL do webhook montada dinamicamente com a rota real do PR #93
    const inputUrl = screen.getByLabelText('URL do webhook do Mercado Pago') as HTMLInputElement;
    expect(inputUrl.value).toMatch(/\/api\/webhooks\/mercadopago$/);
  });

  it('salvar com campos secretos vazios não envia nem apaga segredos já salvos', async () => {
    const saveSpy = vi
      .spyOn(api, 'saveMercadoPagoConfig')
      .mockResolvedValue({ ...CONFIG_MP_MOCK, codtipvenda_boleto: 103 });

    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Mercado Pago' }));

    await waitFor(() => {
      expect(screen.getByDisplayValue('APP_USR-public-key-teste')).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText(/CODTIPVENDA — Boleto/i), {
      target: { value: '103' },
    });
    fireEvent.change(screen.getByLabelText(/CODTIPVENDA — Pix/i), {
      target: { value: '' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledTimes(1);
    });

    const enviado = saveSpy.mock.calls[0][0];
    expect(enviado).toEqual({
      public_key: 'APP_USR-public-key-teste',
      codtipvenda_cartao: 101,
      codtipvenda_pix: null,
      codtipvenda_boleto: 103,
    });
    expect('access_token' in enviado).toBe(false);
    expect('webhook_secret' in enviado).toBe(false);
    expect('limpar_access_token' in enviado).toBe(false);
    expect('limpar_webhook_secret' in enviado).toBe(false);
  });

  it('envia novos segredos apenas quando digitados e limpa os inputs após salvar', async () => {
    const saveSpy = vi
      .spyOn(api, 'saveMercadoPagoConfig')
      .mockResolvedValue(CONFIG_MP_MOCK);

    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Mercado Pago' }));

    await waitFor(() => {
      expect(screen.getByDisplayValue('APP_USR-public-key-teste')).toBeTruthy();
    });

    const inputToken = screen.getByLabelText(/Access Token/i) as HTMLInputElement;
    const inputSecret = screen.getByLabelText(/Segredo do webhook/i) as HTMLInputElement;

    fireEvent.change(inputToken, { target: { value: 'TEST-novo-token-mock' } });
    fireEvent.change(inputSecret, { target: { value: 'segredo-webhook-mock' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith({
        access_token: 'TEST-novo-token-mock',
        webhook_secret: 'segredo-webhook-mock',
        public_key: 'APP_USR-public-key-teste',
        codtipvenda_cartao: 101,
        codtipvenda_pix: 102,
        codtipvenda_boleto: null,
      });
    });

    await waitFor(() => {
      expect(inputToken.value).toBe('');
      expect(inputSecret.value).toBe('');
    });
  });
});
