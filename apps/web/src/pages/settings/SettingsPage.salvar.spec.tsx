import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import SettingsPage from './SettingsPage';
import * as api from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';

/*
 * Issue #78. O TanStack Query troca a função da mutação num efeito, depois da
 * renderização. Um clique entre o preenchimento do formulário e esse efeito
 * roda a função antiga, que via o formulário vazio. Aqui a mutação fica
 * presa às opções da primeira renderização, para abrir essa janela sempre:
 * o salvar só acerta se receber os valores da tela no próprio clique.
 */
vi.mock('@tanstack/react-query', async (original) => {
  const real = await original<typeof import('@tanstack/react-query')>();
  return {
    ...real,
    useMutation: (opcoes: Parameters<typeof real.useMutation>[0]) => {
      const primeiras = useRef(opcoes);
      return real.useMutation(primeiras.current);
    },
  };
});

function abrirAba(nome: string) {
  useAuthStore.setState({
    user: { perfil: 'admin', permissoes: ['admin.config.gerenciar'] } as unknown as api.AdminUser,
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: nome }));
}

async function salvarCartao(titulo: string) {
  const form = (await screen.findByRole('heading', { name: titulo })).closest('form')!;
  fireEvent.click(within(form).getByRole('button', { name: 'Salvar' }));
}

describe('SettingsPage — salvar envia o que está na tela (#78)', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getSettings').mockResolvedValue({
      logo: null,
      logo_rodape: null,
      logo_rodape_efetivo: null,
      cabecalho_orcamento: null,
      favicon: null,
    } as any);
    vi.spyOn(api, 'getSettingsTexts').mockResolvedValue({
      contato: [{ chave: 'contato_email', nome: 'E-mail', valor: 'vendas@exemplo.com' }],
      sociais: [],
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('integrações: empresa padrão, API Gateway e armazenamento', async () => {
    vi.spyOn(api, 'getErpConfig').mockResolvedValue({ codemp: 3 });
    vi.spyOn(api, 'getGatewayConfig').mockResolvedValue({
      configurado: true,
      ambiente: 'sandbox',
      client_id: 'cliente-123',
      client_secret_configurado: true,
      x_token_configurado: true,
      nota_modelo: 45941,
    });
    vi.spyOn(api, 'getArmazenamentoConfig').mockResolvedValue({
      origem: 'painel',
      endpoint: 'https://s3.exemplo.com',
      regiao: 'sa-east-1',
      path_style: true,
      access_key: 'fotos',
      secret_configurada: true,
      bucket_produtos: 'produtos',
      prefixo_produtos: 'Img_Produtos/',
      url_publica_produtos: 'https://s3.exemplo.com/produtos/Img_Produtos/',
      exemplo_foto: null,
    });
    vi.spyOn(api, 'getFotosErp').mockResolvedValue({
      ativo: false,
      erp: null,
      total_copiadas: 0,
      ultima: {
        rodando: false,
        iniciado_em: null,
        terminado_em: null,
        completa: false,
        analisadas: 0,
        pendentes: 0,
        copiadas: 0,
        invalidas: 0,
        erro: null,
      },
    } as any);
    const erp = vi.spyOn(api, 'saveErpConfig').mockResolvedValue({ codemp: 3 });
    const gateway = vi.spyOn(api, 'saveGatewayConfig').mockResolvedValue({} as any);
    const s3 = vi.spyOn(api, 'saveArmazenamentoConfig').mockResolvedValue({} as any);

    abrirAba('Integrações');
    await screen.findByDisplayValue('https://s3.exemplo.com');
    await screen.findByDisplayValue('cliente-123');

    await salvarCartao('Empresa padrão do ERP');
    await waitFor(() => expect(erp).toHaveBeenCalledWith({ codemp: 3 }));

    await salvarCartao('API Gateway do Sankhya');
    await waitFor(() => expect(gateway).toHaveBeenCalled());
    expect(gateway.mock.calls[0][0]).toMatchObject({ clientId: 'cliente-123', notaModelo: 45941 });

    await salvarCartao('Armazenamento de arquivos (S3)');
    await waitFor(() => expect(s3).toHaveBeenCalled());
    expect(s3.mock.calls[0][0]).toMatchObject({
      endpoint: 'https://s3.exemplo.com',
      regiao: 'sa-east-1',
      access_key: 'fotos',
      url_publica_produtos: 'https://s3.exemplo.com/produtos/Img_Produtos/',
    });
  });

  it('e-mail: bloqueio de envios e servidor gravado no painel', async () => {
    vi.spyOn(api, 'getSmtpOrdem').mockResolvedValue({ primeiro: 'principal' });
    vi.spyOn(api, 'getBloqueioEmail').mockResolvedValue({ ativo: true, minutos: 30 });
    vi.spyOn(api, 'getSmtpConfig').mockResolvedValue({
      host: 'smtp.exemplo.com',
      porta: 587,
      usuario: 'envio',
      remetente_email: 'nao-responda@exemplo.com',
      remetente_nome: 'Loja',
      senha_configurada: true,
      origem: 'painel',
    });
    const bloqueio = vi
      .spyOn(api, 'saveBloqueioEmail')
      .mockResolvedValue({ ativo: true, minutos: 30 });
    const smtp = vi.spyOn(api, 'saveSmtpConfig').mockResolvedValue({} as any);

    abrirAba('E-mail');
    await screen.findByDisplayValue('30');
    await waitFor(() => expect(screen.getAllByDisplayValue('smtp.exemplo.com')).toHaveLength(2));

    await salvarCartao('Bloquear envios seguidos');
    await waitFor(() => expect(bloqueio).toHaveBeenCalledWith({ ativo: true, minutos: 30 }));

    const formSmtp = screen.getAllByDisplayValue('smtp.exemplo.com')[0].closest('form')!;
    fireEvent.click(within(formSmtp).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(smtp).toHaveBeenCalled());
    expect(smtp.mock.calls[0][0]).toMatchObject({
      host: 'smtp.exemplo.com',
      porta: 587,
      usuario: 'envio',
    });
  });

  it('app: versão mínima e atual', async () => {
    vi.spyOn(api, 'getAppVersaoConfig').mockResolvedValue({
      versao_minima: '2.0.0',
      versao_atual: '2.3.1',
      loja_url: 'https://loja.exemplo.com/app',
      mensagem: 'Atualize',
      forcar: true,
    });
    const salvar = vi.spyOn(api, 'saveAppVersaoConfig').mockResolvedValue({} as any);

    abrirAba('App');
    await screen.findByDisplayValue('2.3.1');
    await salvarCartao('Atualização do app');
    await waitFor(() => expect(salvar).toHaveBeenCalled());
    expect(salvar.mock.calls[0][0]).toMatchObject({
      versao_minima: '2.0.0',
      versao_atual: '2.3.1',
    });
  });

  it('agente: mantém o modelo gravado', async () => {
    vi.spyOn(api, 'getAgenteConfig').mockResolvedValue({
      modelo: 'modelo-b',
      chave_configurada: true,
      chave_final: 'abcd',
    });
    vi.spyOn(api, 'getAgenteModelos').mockResolvedValue([
      { id: 'modelo-a', nome: 'Modelo A' },
      { id: 'modelo-b', nome: 'Modelo B' },
    ]);
    const salvar = vi.spyOn(api, 'saveAgenteConfig').mockResolvedValue({} as any);

    abrirAba('Agente IA');
    await screen.findByDisplayValue('modelo-b');
    await salvarCartao('Agente de orçamento');
    await waitFor(() =>
      expect(salvar).toHaveBeenCalledWith({ chave: undefined, modelo: 'modelo-b' }),
    );
  });

  it('vitrine: textos de contato', async () => {
    const salvar = vi.spyOn(api, 'saveSettingsTexts').mockResolvedValue(undefined as any);

    abrirAba('Vitrine');
    await screen.findByDisplayValue('vendas@exemplo.com');
    await salvarCartao('Contato');
    await waitFor(() =>
      expect(salvar).toHaveBeenCalledWith({ contato_email: 'vendas@exemplo.com' }),
    );
  });
});
