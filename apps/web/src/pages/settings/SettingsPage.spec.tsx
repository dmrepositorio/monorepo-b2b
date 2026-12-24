import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsPage from './SettingsPage';
import { MemoryRouter } from 'react-router-dom';
import * as api from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';
import { formatarMascaraCnpj, validarCnpj } from '../../lib/cnpj';

function renderSettings(perfil = 'admin') {
  useAuthStore.setState({ user: { perfil, permissoes: ['admin.config.gerenciar'] } as unknown as api.AdminUser });
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const CONFIG_MP_MOCK: api.MercadoPagoConfig = {
  ativo: false,
  modo: 'teste',
  cnpj_teste: null,
  teste_access_token_configurado: true,
  teste_access_token_final: '…4321',
  teste_public_key: 'TEST-public-key-mock',
  teste_webhook_secret_configurado: true,
  teste_webhook_secret_final: '…8765',
  access_token_configurado: true,
  access_token_final: '…9999',
  access_token_origem: 'painel',
  public_key: 'APP_USR-public-key-prod',
  public_key_origem: 'painel',
  webhook_secret_configurado: true,
  webhook_secret_final: '…1111',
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

describe('utilitários de CNPJ de teste', () => {
  it('formata máscara progressiva e valida dígitos verificadores', () => {
    expect(formatarMascaraCnpj('11222333000181')).toBe('11.222.333/0001-81');
    expect(validarCnpj('11.222.333/0001-81')).toBe(true);
    expect(validarCnpj('11222333000182')).toBe(false);
    expect(validarCnpj('00000000000000')).toBe(false);
    expect(validarCnpj('11222333')).toBe(false);
  });
});

describe('SettingsPage — seção Mercado Pago (modo teste)', () => {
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

  it('o supervisor vê só a vitrine, sem as abas de integração', async () => {
    renderSettings('supervisor');
    expect(await screen.findByRole('heading', { name: 'Imagens' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Seções' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Integrações' })).toBeNull();
    expect(api.getMercadoPagoConfig).not.toHaveBeenCalled();
  });

  it('exibe interruptor desligado, modo Teste somente leitura, segredos mascarados, produção recolhida/desabilitada e URL do webhook', async () => {
    renderSettings();

    fireEvent.click(screen.getByRole('button', { name: 'Mercado Pago' }));

    await waitFor(() => {
      expect(screen.getByDisplayValue('TEST-public-key-mock')).toBeTruthy();
    });

    // Interruptor desligado por padrão com texto obrigatório
    const switchAtivo = screen.getByRole('switch', { name: /Mercado Pago ativo/i }) as HTMLInputElement;
    expect(switchAtivo.checked).toBe(false);
    expect(screen.getByText('Desligado')).toBeTruthy();
    expect(
      screen.getByText(/Desligado por padrão\. Ligue só para testar e desligue no fim\./i),
    ).toBeTruthy();

    // Modo Teste fixo somente leitura, sem opção de produção
    const inputModo = screen.getByLabelText(/^Modo/i) as HTMLInputElement;
    expect(inputModo.value).toBe('Teste');
    expect(inputModo.readOnly).toBe(true);
    expect(
      screen.getByText(
        /Nesta versão só o modo teste funciona: o pedido de teste não vai para o ERP e só a empresa de teste vê o pagamento\./i,
      ),
    ).toBeTruthy();

    // CNPJ começa vazio sem CNPJ real em placeholder e com ajuda "vazio = ninguém vê"
    const inputCnpj = screen.getByLabelText(/CNPJ da empresa de teste/i) as HTMLInputElement;
    expect(inputCnpj.value).toBe('');
    expect(inputCnpj.placeholder).toBe('00.000.000/0000-00');
    expect(screen.getByText(/vazio = ninguém vê/i)).toBeTruthy();

    // Segredos de teste nunca entram no value dos inputs e usam type="password"
    const inputTokenTeste = screen.getByLabelText(/Access Token de teste/i) as HTMLInputElement;
    const inputSecretTeste = screen.getByLabelText(
      /Segredo do webhook de teste/i,
    ) as HTMLInputElement;

    expect(inputTokenTeste.type).toBe('password');
    expect(inputTokenTeste.value).toBe('');
    expect(inputTokenTeste.placeholder).toContain('Configurado (…4321)');

    expect(inputSecretTeste.type).toBe('password');
    expect(inputSecretTeste.value).toBe('');
    expect(inputSecretTeste.placeholder).toContain('Configurado (…8765)');

    // Grupo de produção recolhido e com campos desabilitados
    const summaryProd = screen.getByText('Produção (ainda não liberada)');
    const detailsProd = summaryProd.closest('details');
    expect(detailsProd).toBeTruthy();
    expect(detailsProd?.open).toBe(false);
    expect(
      (screen.getByLabelText(/Access Token \(produção\)/i) as HTMLInputElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByLabelText(/Public Key \(produção\)/i) as HTMLInputElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByLabelText(/Segredo do webhook \(produção\)/i) as HTMLInputElement).disabled,
    ).toBe(true);

    // URL do webhook com aviso do segredo de teste
    const inputUrl = screen.getByLabelText('URL do webhook do Mercado Pago') as HTMLInputElement;
    expect(inputUrl.value).toMatch(/\/api\/webhooks\/mercadopago$/);
    expect(
      screen.getByText(/use o segredo do webhook de TESTE nesse webhook/i),
    ).toBeTruthy();
  });

  it('salvar com campos secretos vazios não envia segredos e envia cnpj_teste: null quando vazio', async () => {
    const saveSpy = vi
      .spyOn(api, 'saveMercadoPagoConfig')
      .mockResolvedValue({ ...CONFIG_MP_MOCK, codtipvenda_boleto: 103 });

    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Mercado Pago' }));

    await waitFor(() => {
      expect(screen.getByDisplayValue('TEST-public-key-mock')).toBeTruthy();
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
      ativo: false,
      modo: 'teste',
      cnpj_teste: null,
      teste_public_key: 'TEST-public-key-mock',
      codtipvenda_cartao: 101,
      codtipvenda_pix: null,
      codtipvenda_boleto: 103,
    });
    expect('teste_access_token' in enviado).toBe(false);
    expect('teste_webhook_secret' in enviado).toBe(false);
    expect('limpar_teste_access_token' in enviado).toBe(false);
    expect('limpar_teste_webhook_secret' in enviado).toBe(false);
    expect('access_token' in enviado).toBe(false);
    expect('public_key' in enviado).toBe(false);
    expect('webhook_secret' in enviado).toBe(false);
  });

  it('exige confirmação ao ligar ativo, aplica máscara/validação de CNPJ e envia PATCH completo do contrato', async () => {
    const saveSpy = vi
      .spyOn(api, 'saveMercadoPagoConfig')
      .mockResolvedValue({ ...CONFIG_MP_MOCK, ativo: true, cnpj_teste: '11222333000181' });

    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Mercado Pago' }));

    await waitFor(() => {
      expect(screen.getByDisplayValue('TEST-public-key-mock')).toBeTruthy();
    });

    // Tenta ligar: exige confirmação explícita antes de virar ativo=true
    const switchAtivo = screen.getByRole('switch', { name: /Mercado Pago ativo/i }) as HTMLInputElement;
    fireEvent.click(switchAtivo);

    expect(switchAtivo.checked).toBe(false);
    expect(screen.getByRole('alertdialog')).toBeTruthy();

    // Cancelar mantém desligado
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(switchAtivo.checked).toBe(false);
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // Liga novamente e confirma
    fireEvent.click(switchAtivo);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar ativação' }));
    expect(switchAtivo.checked).toBe(true);
    expect(screen.getByText('Ligado')).toBeTruthy();

    // CNPJ inválido bloqueia o PATCH
    const inputCnpj = screen.getByLabelText(/CNPJ da empresa de teste/i) as HTMLInputElement;
    fireEvent.change(inputCnpj, { target: { value: '11222333000199' } });
    expect(inputCnpj.value).toBe('11.222.333/0001-99');

    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByText(/CNPJ da empresa de teste inválido/i)).toBeTruthy();
    expect(saveSpy).not.toHaveBeenCalled();

    // CNPJ sintético válido + novos segredos de teste
    fireEvent.change(inputCnpj, { target: { value: '11222333000181' } });
    expect(inputCnpj.value).toBe('11.222.333/0001-81');

    const inputTokenTeste = screen.getByLabelText(/Access Token de teste/i) as HTMLInputElement;
    const inputSecretTeste = screen.getByLabelText(
      /Segredo do webhook de teste/i,
    ) as HTMLInputElement;

    fireEvent.change(inputTokenTeste, { target: { value: 'TEST-novo-token-mock' } });
    fireEvent.change(inputSecretTeste, { target: { value: 'segredo-webhook-teste-mock' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith({
        ativo: true,
        modo: 'teste',
        cnpj_teste: '11222333000181',
        teste_access_token: 'TEST-novo-token-mock',
        teste_public_key: 'TEST-public-key-mock',
        teste_webhook_secret: 'segredo-webhook-teste-mock',
        codtipvenda_cartao: 101,
        codtipvenda_pix: 102,
        codtipvenda_boleto: null,
      });
    });

    await waitFor(() => {
      expect(inputTokenTeste.value).toBe('');
      expect(inputSecretTeste.value).toBe('');
    });
  });

  it('ações de limpar segredos de teste enviam limpar_teste_access_token e limpar_teste_webhook_secret', async () => {
    const saveSpy = vi
      .spyOn(api, 'saveMercadoPagoConfig')
      .mockResolvedValue(CONFIG_MP_MOCK);

    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Mercado Pago' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Limpar Access Token de teste' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Limpar Access Token de teste' }));
    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith({ limpar_teste_access_token: true });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Limpar segredo do webhook de teste' }));
    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith({ limpar_teste_webhook_secret: true });
    });
  });

  it('mantém botão Salvar desabilitado enquanto GET /settings/mercadopago ainda não carregou e não envia PATCH', async () => {
    vi.spyOn(api, 'getMercadoPagoConfig').mockReturnValue(new Promise(() => {}));
    const saveSpy = vi.spyOn(api, 'saveMercadoPagoConfig').mockResolvedValue(CONFIG_MP_MOCK);

    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Mercado Pago' }));

    await waitFor(() => {
      expect(screen.getByText(/Carregando configurações/i)).toBeTruthy();
    });

    const btnSalvar = screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement;
    expect(btnSalvar.disabled).toBe(true);

    // Mesmo tentando submeter o form diretamente (ex.: tecla Enter), o PATCH não é disparado.
    fireEvent.submit(btnSalvar.closest('form')!);
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('mantém botão Salvar desabilitado quando GET /settings/mercadopago falha e não sobrescreve com null', async () => {
    vi.spyOn(api, 'getMercadoPagoConfig').mockRejectedValue(new Error('Falha ao consultar API'));
    const saveSpy = vi.spyOn(api, 'saveMercadoPagoConfig').mockResolvedValue(CONFIG_MP_MOCK);

    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Mercado Pago' }));

    await waitFor(() => {
      expect(screen.getByText(/Falha ao consultar API/i)).toBeTruthy();
    });

    const btnSalvar = screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement;
    expect(btnSalvar.disabled).toBe(true);

    fireEvent.submit(btnSalvar.closest('form')!);
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('quando public_key de produção vem do .env, produção segue desabilitada e salvar não envia public_key no PATCH', async () => {
    vi.spyOn(api, 'getMercadoPagoConfig').mockResolvedValue({
      ...CONFIG_MP_MOCK,
      public_key: 'APP_USR-env-key-mock',
      public_key_origem: 'env',
    });
    const saveSpy = vi.spyOn(api, 'saveMercadoPagoConfig').mockResolvedValue({
      ...CONFIG_MP_MOCK,
      public_key: 'APP_USR-env-key-mock',
      public_key_origem: 'env',
    });

    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Mercado Pago' }));

    await waitFor(() => {
      expect(screen.getByDisplayValue('TEST-public-key-mock')).toBeTruthy();
    });

    const btnSalvar = screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement;
    expect(btnSalvar.disabled).toBe(false);

    fireEvent.click(btnSalvar);

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledTimes(1);
    });

    const enviado = saveSpy.mock.calls[0][0];
    expect('public_key' in enviado).toBe(false);
    expect(enviado.teste_public_key).toBe('TEST-public-key-mock');
  });
});

describe('SettingsPage — aba Integrações (armazenamento S3)', () => {
  const CONFIG: api.ArmazenamentoConfig = {
    origem: 'env',
    endpoint: 'https://s3.vendarapida.cloud',
    regiao: 'us-east-1',
    path_style: true,
    access_key: 'b2b-fotos',
    secret_configurada: true,
    bucket_produtos: 'produtos',
    prefixo_produtos: 'Img_Produtos/',
    url_publica_produtos: 'https://s3.vendarapida.cloud/produtos/Img_Produtos/',
    exemplo_foto: 'https://s3.vendarapida.cloud/produtos/Img_Produtos/240_1.png',
  };

  beforeEach(() => {
    vi.spyOn(api, 'getSettings').mockResolvedValue({
      logo: null,
      logo_rodape: null,
      logo_rodape_efetivo: null,
      cabecalho_orcamento: null,
      favicon: null,
    } as any);
    vi.spyOn(api, 'getArmazenamentoConfig').mockResolvedValue(CONFIG);
    vi.spyOn(api, 'getErpConfig').mockResolvedValue({ codemp: 1 });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('mostra a origem, o link de exemplo e nunca preenche a chave secreta', async () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Integrações' }));

    expect(await screen.findByDisplayValue('https://s3.vendarapida.cloud')).toBeTruthy();
    expect(screen.getByText(/Hoje vale a configuração do servidor/)).toBeTruthy();
    expect(screen.getByText(/Exemplo em vigor: .*\/Img_Produtos\/240_1\.png/)).toBeTruthy();
    expect((screen.getByLabelText('Chave secreta') as HTMLInputElement).value).toBe('');
  });

  it('salvar sem digitar a chave secreta não a envia', async () => {
    const salvar = vi.spyOn(api, 'saveArmazenamentoConfig').mockResolvedValue(CONFIG);
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Integrações' }));
    await screen.findByDisplayValue('https://s3.vendarapida.cloud');

    fireEvent.click(
      within(
        screen.getByText('Armazenamento de arquivos (S3)').closest('form')!,
      ).getByRole('button', { name: 'Salvar' }),
    );

    await waitFor(() => expect(salvar).toHaveBeenCalled());
    expect(salvar.mock.calls[0][0]).toEqual({
      endpoint: 'https://s3.vendarapida.cloud',
      regiao: 'us-east-1',
      path_style: true,
      access_key: 'b2b-fotos',
      secret_key: undefined,
      bucket_produtos: 'produtos',
      prefixo_produtos: 'Img_Produtos/',
      url_publica_produtos: 'https://s3.vendarapida.cloud/produtos/Img_Produtos/',
    });
  });

  it('mostra cada etapa do teste', async () => {
    vi.spyOn(api, 'testArmazenamento').mockResolvedValue({
      ok: false,
      url: 'https://s3.vendarapida.cloud/produtos/Img_Produtos/999999999_1.png',
      etapas: [
        { etapa: 'Envio de Img_Produtos/999999999_1.png', ok: true },
        { etapa: 'Link público, sem login', ok: false, detalhe: 'Respondeu 403.' },
      ],
    });
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Integrações' }));
    await screen.findByDisplayValue('https://s3.vendarapida.cloud');

    const cartao = screen.getByText('Armazenamento de arquivos (S3)').closest('form')!;
    fireEvent.click(within(cartao).getByRole('button', { name: 'Testar' }));

    expect(await screen.findByText('O teste falhou.')).toBeTruthy();
    expect(screen.getByText(/Respondeu 403/)).toBeTruthy();
  });
});

const GATEWAY_VAZIO: api.GatewayConfig = {
  configurado: false,
  ambiente: null,
  client_id: null,
  client_secret_configurado: false,
  x_token_configurado: false,
  nota_modelo: null,
};

describe('SettingsPage — aba Integrações (empresa padrão do ERP)', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getSettings').mockResolvedValue({
      logo: null,
      logo_rodape: null,
      logo_rodape_efetivo: null,
      cabecalho_orcamento: null,
      favicon: null,
    } as any);
    vi.spyOn(api, 'getErpConfig').mockResolvedValue({ codemp: 3 });
    vi.spyOn(api, 'getGatewayConfig').mockResolvedValue(GATEWAY_VAZIO);
    vi.spyOn(api, 'getArmazenamentoConfig').mockResolvedValue({
      origem: null,
      endpoint: null,
      regiao: 'us-east-1',
      path_style: true,
      access_key: null,
      secret_configurada: false,
      bucket_produtos: 'produtos',
      prefixo_produtos: 'Img_Produtos/',
      url_publica_produtos: null,
      exemplo_foto: null,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  async function abrir() {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Integrações' }));
    await screen.findByDisplayValue('3');
  }

  it('mostra só a empresa padrão, sem URL, usuário, senha nem botão de teste da conexão antiga', async () => {
    await abrir();
    const cartao = screen.getByText('Empresa padrão do ERP').closest('form')!;
    expect(within(cartao).getByLabelText(/Empresa padrão \(CODEMP\)/)).toBeTruthy();
    expect(within(cartao).queryByLabelText('Senha')).toBeNull();
    expect(within(cartao).queryByLabelText('Endereço')).toBeNull();
    expect(within(cartao).queryByRole('button', { name: 'Testar' })).toBeNull();
    expect('testErp' in api).toBe(false);
  });

  it('salva só o codemp', async () => {
    const salvar = vi.spyOn(api, 'saveErpConfig').mockResolvedValue({ codemp: 5 });
    await abrir();
    const cartao = screen.getByText('Empresa padrão do ERP').closest('form')!;
    fireEvent.change(within(cartao).getByLabelText(/Empresa padrão/), { target: { value: '5' } });
    fireEvent.click(within(cartao).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(salvar).toHaveBeenCalledWith({ codemp: 5 }));
    expect(await within(cartao).findByText('Salvo.')).toBeTruthy();
  });

  it('vazio envia null e mostra o erro da API', async () => {
    const salvar = vi
      .spyOn(api, 'saveErpConfig')
      .mockRejectedValue({ response: { data: { status: 'error', error: 'Empresa 9 não existe no ERP.' } } });
    await abrir();
    const cartao = screen.getByText('Empresa padrão do ERP').closest('form')!;
    fireEvent.change(within(cartao).getByLabelText(/Empresa padrão/), { target: { value: '' } });
    fireEvent.click(within(cartao).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(salvar).toHaveBeenCalledWith({ codemp: null }));
    expect(await within(cartao).findByText('Empresa 9 não existe no ERP.')).toBeTruthy();
  });
});

describe('SettingsPage — API Gateway do Sankhya', () => {
  const GRAVADO: api.GatewayConfig = {
    configurado: true,
    ambiente: 'sandbox',
    client_id: 'cliente-123',
    client_secret_configurado: true,
    x_token_configurado: true,
    nota_modelo: 45941,
  };

  beforeEach(() => {
    vi.spyOn(api, 'getSettings').mockResolvedValue({
      logo: null,
      logo_rodape: null,
      logo_rodape_efetivo: null,
      cabecalho_orcamento: null,
      favicon: null,
    } as any);
    vi.spyOn(api, 'getErpConfig').mockResolvedValue({ codemp: 1 });
    vi.spyOn(api, 'getGatewayConfig').mockResolvedValue(GRAVADO);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  async function abrir() {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Integrações' }));
    await screen.findByDisplayValue('cliente-123');
  }

  it('se a leitura falhar, não mostra formulário em branco para salvar por cima', async () => {
    cleanup();
    vi.spyOn(api, 'getGatewayConfig').mockRejectedValue(new Error('fora do ar'));
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Integrações' }));
    expect(await screen.findByText(/fora do ar/)).toBeTruthy();
    expect(screen.queryByLabelText('Client ID')).toBeNull();
  });

  it('mostra Client ID e nota modelo, sem preencher os segredos', async () => {
    await abrir();
    expect((screen.getByLabelText('Client Secret') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('X-Token') as HTMLInputElement).value).toBe('');
    expect(
      (screen.getByLabelText(/Nota modelo do pedido/) as HTMLInputElement).value,
    ).toBe('45941');
  });

  it('salvar só a nota modelo não envia segredos', async () => {
    const salvar = vi.spyOn(api, 'saveGatewayConfig').mockResolvedValue(GRAVADO);
    await abrir();
    fireEvent.change(screen.getByLabelText(/Nota modelo do pedido/), {
      target: { value: '50001' },
    });
    fireEvent.submit(screen.getByText('API Gateway do Sankhya').closest('form')!);
    await waitFor(() => expect(salvar).toHaveBeenCalled());
    expect(salvar.mock.calls[0][0]).toEqual({
      clientId: 'cliente-123',
      clientSecret: undefined,
      xToken: undefined,
      ambiente: 'sandbox',
      confirmar: undefined,
      notaModelo: 50001,
    });
  });

  it('teste mostra a empresa encontrada no Gateway', async () => {
    vi.spyOn(api, 'testGateway').mockResolvedValue({
      ok: true,
      empresa: { codemp: 1, nome: 'MATRIZ' },
      erro: null,
    });
    await abrir();
    fireEvent.click(screen.getByRole('button', { name: 'Testar Gateway' }));
    expect(await screen.findByText(/Gateway conectado\. Empresa 1: MATRIZ/)).toBeTruthy();
  });
});

describe('SettingsPage — fotos de produto do ERP', () => {
  const PARADA: api.StatusCopiaFotos = {
    rodando: false,
    iniciado_em: null,
    terminado_em: null,
    completa: false,
    analisadas: 0,
    pendentes: 0,
    copiadas: 0,
    invalidas: 0,
    erro: null,
  };

  beforeEach(() => {
    vi.spyOn(api, 'getSettings').mockResolvedValue({
      logo: null,
      logo_rodape: null,
      logo_rodape_efetivo: null,
      cabecalho_orcamento: null,
      favicon: null,
    } as any);
    vi.spyOn(api, 'getErpConfig').mockResolvedValue({ codemp: 1 });
    vi.spyOn(api, 'getArmazenamentoConfig').mockResolvedValue({
      origem: 'env',
      endpoint: 'https://s3.exemplo.com',
      regiao: 'us-east-1',
      path_style: true,
      access_key: 'b2b',
      secret_configurada: true,
      bucket_produtos: 'produtos',
      prefixo_produtos: 'Img_Produtos/',
      url_publica_produtos: null,
      exemplo_foto: null,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('desligada: o botão Copiar agora fica bloqueado e ligar chama a API', async () => {
    vi.spyOn(api, 'getFotosErp').mockResolvedValue({ ativo: false, erp: 'http://erp.exemplo.com:8380/mge', total_copiadas: 0, ultima: PARADA });
    const salvar = vi
      .spyOn(api, 'saveFotosErp')
      .mockResolvedValue({ ativo: true, erp: 'http://erp.exemplo.com:8380/mge', total_copiadas: 0, ultima: PARADA });
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Integrações' }));

    const caixa = await screen.findByLabelText('Copiar as fotos do ERP automaticamente');
    expect((screen.getByRole('button', { name: 'Copiar agora' }) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect((caixa as HTMLInputElement).disabled).toBe(false));
    fireEvent.click(caixa);
    await waitFor(() => expect(salvar).toHaveBeenCalledWith(true, expect.anything()));
  });

  it('ligada: mostra o total, o resultado da última cópia e copia agora', async () => {
    vi.spyOn(api, 'getFotosErp').mockResolvedValue({
      ativo: true,
      erp: 'http://zapi.exemplo.com:8180/mge',
      total_copiadas: 151764,
      ultima: {
        ...PARADA,
        iniciado_em: '2026-12-14T12:00:00Z',
        terminado_em: '2026-12-14T12:30:00Z',
        copiadas: 5000,
        pendentes: 120,
      },
    });
    const copiar = vi
      .spyOn(api, 'copiarFotosErp')
      .mockResolvedValue({ ativo: true, erp: 'http://zapi.exemplo.com:8180/mge', total_copiadas: 151764, ultima: { ...PARADA, rodando: true } });
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Integrações' }));

    expect(await screen.findByText('151.764')).toBeTruthy();
    expect(screen.getByText('http://zapi.exemplo.com:8180/mge')).toBeTruthy();
    expect(screen.getByText(/5\.000 enviadas, 120 ficaram para a próxima/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar agora' }));
    await waitFor(() => expect(copiar).toHaveBeenCalled());
  });
});
