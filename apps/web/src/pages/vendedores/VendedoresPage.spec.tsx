import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VendedoresPage from './VendedoresPage';
import * as api from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';

const SINC: api.SincronizacaoVendedores = {
  configurado: true,
  total: 3,
  ativos: 2,
  avisos: 1,
  removidos: 0,
  ultima_completa: '2026-12-15T10:00:00.000Z',
  ultima: {
    rodando: false,
    tipo: 'completa',
    caminho: 'usuarios',
    iniciado_em: '2026-12-15T09:59:00.000Z',
    terminado_em: '2026-12-15T10:00:00.000Z',
    lidos: 3,
    ilegiveis: 1,
    removidos: 0,
    erro: null,
  },
};

const vend = (codvend: number, extra: Partial<api.VendedorErp> = {}): api.VendedorErp => ({
  codvend,
  nome: `VEND${codvend}`,
  ativo: true,
  tipo: 4,
  email: null,
  codemp: 1,
  nome_empresa: 'EMPRESA',
  codparc: null,
  nome_parceiro: null,
  nome_gerente: null,
  nome_cencus: null,
  nome_regiao: null,
  codusu: null,
  nome_usuario: null,
  email_usuario: null,
  erro_leitura: null,
  removido_no_erp: false,
  sincronizado_em: '2026-12-15T10:00:00.000Z',
  ...extra,
});

function renderizar(perfil = 'admin', permissoes: string[] = []) {
  useAuthStore.setState({ user: { perfil, permissoes } as never });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <VendedoresPage />
    </QueryClientProvider>,
  );
}

describe('VendedoresPage', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getSincronizacaoVendedores').mockResolvedValue(SINC);
    vi.spyOn(api, 'listVendedoresErp').mockResolvedValue([
      vend(9, { nome_usuario: 'MARIA' }),
      vend(362, { tipo: null, erro_leitura: 'O Gateway não devolve este vendedor.' }),
    ]);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('mostra totais, a última sincronização e o aviso de quem a API não leu', async () => {
    renderizar();
    expect(await screen.findByText('VEND9')).toBeTruthy();
    expect(screen.getByText('MARIA')).toBeTruthy();
    expect(screen.getByText('não lido pela API')).toBeTruthy();
    expect(screen.getByText('Situação desconhecida')).toBeTruthy();
    expect(screen.getByText('1 com aviso')).toBeTruthy();
    expect(screen.getByText(/carga completa\) em .*: 3 lidos, 1 com aviso/)).toBeTruthy();
    expect(api.listVendedoresErp).toHaveBeenCalledWith({ situacao: 'ativos' });
  });

  it('filtra por situação e sincroniza', async () => {
    const sinc = vi.spyOn(api, 'sincronizarVendedores').mockResolvedValue(SINC);
    renderizar();
    await screen.findByText('VEND9');
    fireEvent.change(screen.getByLabelText('Situação'), { target: { value: 'aviso' } });
    await waitFor(() =>
      expect(api.listVendedoresErp).toHaveBeenLastCalledWith({ situacao: 'aviso' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sincronizar' }));
    await waitFor(() => expect(sinc).toHaveBeenCalledWith(false));
    fireEvent.click(screen.getByRole('button', { name: 'Carga completa' }));
    await waitFor(() => expect(sinc).toHaveBeenCalledWith(true));
  });

  it('sem permissão de gerenciar, não mostra os botões de sincronizar', async () => {
    renderizar('vendedor', ['admin.usuarios.ver']);
    await screen.findByText('VEND9');
    expect(screen.queryByRole('button', { name: 'Sincronizar' })).toBeNull();
  });

  it('sem Gateway configurado, explica onde configurar', async () => {
    vi.mocked(api.getSincronizacaoVendedores).mockResolvedValue({ ...SINC, configurado: false });
    vi.mocked(api.listVendedoresErp).mockResolvedValue([]);
    renderizar();
    expect(await screen.findByText(/Configure a API Gateway do Sankhya/)).toBeTruthy();
  });

  it('convite: abre em janela, fecha no Esc e devolve o foco', async () => {
    renderizar();
    await screen.findByText('VEND9');
    const botao = (await screen.findAllByRole('button', { name: 'Convidar' }))[0];
    botao.focus();
    fireEvent.click(botao);
    const janela = await screen.findByRole('dialog', { name: 'Convidar VEND9' });
    expect(janela.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(janela, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(botao));
  });
});
