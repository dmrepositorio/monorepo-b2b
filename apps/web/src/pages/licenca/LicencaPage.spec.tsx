import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../lib/api';
import * as dialogos from '../../lib/dialogos';
import { MENU_PAINEL, podeVer, SO_ADMIN } from '../../lib/menu';
import LicencaPage from './LicencaPage';

const CHAVES = ['acesso_vendedor', 'acesso_cliente', 'catalogo_publico', 'pagamento_online', 'busca_veiculo', 'novo'];
const licenca = (desligados: string[] = [], clientes = 12): api.Licenca => ({
  contas: { acesso_cliente: clientes, acesso_vendedor: 3 },
  recursos: CHAVES.map((chave) => ({ chave, nome: chave, descricao: 'x', ligado: !desligados.includes(chave) })),
});

async function abrir(l = licenca()) {
  vi.spyOn(api, 'getLicenca').mockResolvedValue(l);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LicencaPage />
    </QueryClientProvider>,
  );
  await screen.findByRole('switch', { name: 'busca_veiculo' });
}
const botao = () => screen.getByRole('button', { name: 'Salvar licença' }) as HTMLButtonElement;
const chave = (n: string) => screen.getByRole('switch', { name: n });

describe('LicencaPage', () => {
  let salvar: ReturnType<typeof vi.spyOn>;
  let perguntar: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    salvar = vi.spyOn(api, 'saveLicenca').mockImplementation(async (d) => licenca(d));
    perguntar = vi.spyOn(dialogos, 'confirmar').mockResolvedValue(true);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('só portal do vendedor desliga cliente, catálogo público e pagamento, avisando quantas contas perdem o acesso', async () => {
    await abrir(licenca(['busca_veiculo']));
    fireEvent.click(screen.getByRole('radio', { name: /Só portal do vendedor/ }));
    fireEvent.click(botao());
    await waitFor(() => expect(salvar).toHaveBeenCalled());
    expect((perguntar.mock.calls[0] as any)[0].descricao).toContain('12 contas de cliente');
    expect([...(salvar.mock.calls[0] as any)[0]].sort()).toEqual([
      'acesso_cliente', 'busca_veiculo', 'catalogo_publico', 'pagamento_online',
    ]);
    expect(await screen.findByText('Licença salva.')).toBeTruthy();
  });

  it('cancelar a confirmação não grava', async () => {
    perguntar.mockResolvedValue(false);
    await abrir();
    fireEvent.click(chave('acesso_cliente'));
    fireEvent.click(botao());
    await waitFor(() => expect(perguntar).toHaveBeenCalled());
    expect(salvar).not.toHaveBeenCalled();
  });

  it('recurso comum salva sem perguntar; sem mudança, o botão fica bloqueado', async () => {
    await abrir();
    expect(botao().disabled).toBe(true);
    fireEvent.click(chave('busca_veiculo'));
    expect(screen.getByText(/desligar busca_veiculo/)).toBeTruthy();
    fireEvent.click(botao());
    await waitFor(() => expect(salvar).toHaveBeenCalledWith(['busca_veiculo']));
    expect(perguntar).not.toHaveBeenCalled();
  });

  it('sem cliente, o pagamento online fica preso; voltar ao completo religa os três', async () => {
    await abrir(licenca(['acesso_cliente', 'catalogo_publico', 'pagamento_online']));
    expect((screen.getByRole('radio', { name: /Só portal/ }) as HTMLInputElement).checked).toBe(true);
    expect((chave('pagamento_online') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /B2B completo/ }));
    fireEvent.click(botao());
    await waitFor(() => expect(salvar).toHaveBeenCalledWith([]));
  });

  it('recurso novo da API aparece mesmo sem grupo definido', async () => {
    await abrir();
    expect(chave('novo')).toBeTruthy();
  });

  it('o menu só mostra para o admin, mesmo com todas as permissões', () => {
    const item = MENU_PAINEL.find((m) => m.to === '/licenca');
    expect(item?.permissao).toBe(SO_ADMIN);
    expect(podeVer({ perfil: 'supervisor', permissoes: ['admin.config.gerenciar'] }, SO_ADMIN)).toBe(false);
    expect(podeVer({ perfil: 'admin', permissoes: [] }, SO_ADMIN)).toBe(true);
  });
});
