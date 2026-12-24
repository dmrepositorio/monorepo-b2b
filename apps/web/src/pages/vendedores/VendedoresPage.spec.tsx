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
      vend(20, { tipo: 1, codemp: 2, nome_empresa: 'FILIAL' }),
      vend(31, { ativo: false }),
      vend(362, { ativo: false, tipo: null, erro_leitura: 'O Gateway não devolve este vendedor.' }),
    ]);
    vi.spyOn(api, 'listAcessosVendedores').mockResolvedValue([
      { codvend: 9, situacao: 'ativo', email: 'maria@exemplo.com', convite_expira_em: null },
      { codvend: 31, situacao: 'ativo', email: 'saiu@exemplo.com', convite_expira_em: null },
    ]);
    vi.spyOn(api, 'getCarteiraVendedores').mockResolvedValue({ em_uso: true, todos_clientes: [20] });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const nomes = () => screen.queryAllByText(/^VEND\d+$/).map((e) => e.textContent);
  const filtrar = (campo: string, value: string) =>
    fireEvent.change(screen.getByLabelText(campo), { target: { value } });

  it('a busca filtra pelo texto e também deixa escolher na lista', async () => {
    renderizar();
    await waitFor(() => expect(nomes()).toEqual(['VEND9', 'VEND20']));
    const campo = screen.getByRole('combobox', { name: 'Buscar' });
    fireEvent.change(campo, { target: { value: 'vend' } });
    expect(screen.getAllByRole('option', { name: /^VEND/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole('option', { name: /^VEND20/ }));
    expect(nomes()).toEqual(['VEND20']);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar Buscar' }));
    expect(nomes()).toEqual(['VEND9', 'VEND20']);
  });

  it('começa nos ativos e filtra por tipo, situação, acesso, carteira e empresa', async () => {
    renderizar();
    await screen.findByText('maria@exemplo.com');
    await waitFor(() => expect(nomes()).toEqual(['VEND9', 'VEND20']));
    expect(screen.getByText(/Situação conferida no Sankhya em/)).toBeTruthy();

    filtrar('Tipo', '1');
    expect(nomes()).toEqual(['VEND20']);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    filtrar('Acesso ao B2B', 'sem_acesso');
    expect(nomes()).toEqual(['VEND20']);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    filtrar('Carteira', 'propria');
    expect(nomes()).toEqual(['VEND9']);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    filtrar('Empresa', '2');
    expect(nomes()).toEqual(['VEND20']);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    filtrar('Situação', 'inativos');
    expect(nomes()).toEqual(['VEND31']);
    filtrar('Situação', 'aviso');
    expect(nomes()).toEqual(['VEND362']);
    expect(screen.getByText('O Gateway não devolve este vendedor.')).toBeTruthy();
    expect(api.listVendedoresErp).toHaveBeenCalledTimes(1);
  });

  it('avisa quem está inativo no Sankhya e ainda tem acesso, e leva até a pessoa', async () => {
    renderizar();
    expect(await screen.findByText(/VEND31 está inativo no Sankhya, mas ainda tem acesso/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ver quem é' }));
    expect(nomes()).toEqual(['VEND31']);
    expect(screen.getByRole('button', { name: 'Desativar o acesso de VEND31' })).toBeTruthy();
  });

  it('confere no Sankhya com a leitura completa e recarrega a lista no fim', async () => {
    const rodando = { ...SINC, ultima: { ...SINC.ultima, rodando: true } };
    const sinc = vi.spyOn(api, 'sincronizarVendedores').mockResolvedValue(rodando);
    renderizar();
    fireEvent.click(await screen.findByRole('button', { name: 'Conferir no Sankhya' }));
    await waitFor(() => expect(sinc).toHaveBeenCalledWith(true));
    expect(await screen.findByRole('button', { name: 'Conferindo…' })).toBeTruthy();
    expect(await screen.findByText(/Situação dos vendedores conferida/, {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => expect(api.listVendedoresErp).toHaveBeenCalledTimes(2));
  });

  it('muda a carteira pela lista de seleção', async () => {
    const definir = vi.spyOn(api, 'definirCarteiraVendedor').mockResolvedValue(undefined as never);
    renderizar();
    const campo = (await screen.findByLabelText('Carteira de VEND9')) as HTMLSelectElement;
    expect(campo.value).toBe('propria');
    fireEvent.change(campo, { target: { value: 'todos' } });
    await waitFor(() => expect(definir).toHaveBeenCalledWith(9, true));
    expect(await screen.findByText('VEND9 agora vê todos os clientes.')).toBeTruthy();
  });

  it('sem permissão de gerenciar, só mostra', async () => {
    renderizar('vendedor', ['admin.usuarios.ver']);
    await screen.findByText('VEND9');
    expect(screen.queryByRole('button', { name: /Conferir|Desativar|Convidar/ })).toBeNull();
    expect(screen.queryByLabelText('Carteira de VEND9')).toBeNull();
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
    const botao = await screen.findByRole('button', { name: 'Convidar: VEND20' });
    botao.focus();
    fireEvent.click(botao);
    const janela = await screen.findByRole('dialog', { name: 'Convidar VEND20' });
    expect(janela.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(janela, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(botao));
  });
});
