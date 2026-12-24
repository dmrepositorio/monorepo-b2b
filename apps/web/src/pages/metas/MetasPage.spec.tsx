import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialogos } from '../../components/ui/dialogos';
import MetasPage from './MetasPage';
import * as api from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';

const vend = (codvend: number, nome: string, extra: Partial<api.VendedorErp> = {}): api.VendedorErp => ({
  codvend,
  nome,
  ativo: true,
  tipo: 4,
  email: null,
  codemp: 1,
  nome_empresa: null,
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
  sincronizado_em: null,
  ...extra,
});

function renderizar(perfil = 'admin', permissoes: string[] = []) {
  useAuthStore.setState({ user: { perfil, permissoes } as never });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MetasPage />
      <Dialogos />
    </QueryClientProvider>,
  );
}

const erroApi = (msg: string) => ({ response: { data: { status: 'error', error: msg } } });

const ano = (
  a: number,
  primeiro: number,
  vendedores: Record<number, Record<number, Partial<api.MetaMes>>>,
): api.MetasAno => ({
  ano: a,
  primeiro_mes_editavel: primeiro,
  vendedores: Object.entries(vendedores).map(([cod, m]) => ({
    codvend: Number(cod),
    meses: Array.from({ length: 12 }, (_, i) => ({ valor: 0, percentual: 0, editavel: true, ...m[i + 1] })),
  })),
});

describe('MetasPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 18, 12));
    vi.spyOn(api, 'listVendedoresErp').mockResolvedValue([
      vend(9, 'ANA'),
      vend(12, 'BRUNO'),
      vend(30, 'CARLOS INATIVO', { ativo: false }),
      vend(31, 'DORA INATIVA', { ativo: false }),
    ]);
    vi.spyOn(api, 'listMetas').mockImplementation(async (a) =>
      a === 2026
        ? ano(2026, 11, {
            9: { 5: { valor: 700 }, 11: { valor: 150000, percentual: 75 }, 12: { percentual: 60 } },
            12: { 11: { valor: 50000, percentual: 25 }, 12: { percentual: 40 } },
            31: { 11: { valor: 1000, editavel: false } },
          })
        : ano(a, a < 2026 ? 13 : 1, a < 2026 ? { 9: { 3: { valor: 333 } } } : {}),
    );
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const abrir = async (nome: string) => {
    fireEvent.click(await screen.findByRole('button', { name: `Metas de ${nome}` }));
    return within(await screen.findByRole('dialog'));
  };

  it('mostra o ano vigente por mês, com total por vendedor e por mês', async () => {
    renderizar();
    const linha = (await screen.findByRole('button', { name: 'Metas de ANA' })).closest('tr')!;
    expect(api.listMetas).toHaveBeenCalledWith(2026);
    expect([...linha.cells].map((c) => c.textContent).filter((t) => t !== '–')).toEqual([
      'ANACódigo 9', '700', '150.000', '150.700',
    ]);
    expect(screen.getAllByText('200.000')).toHaveLength(1);
    expect(screen.queryByText('DORA INATIVA')).toBeNull();
  });

  it('filtra e escolhe vendedor pela seleção com busca', async () => {
    renderizar();
    await screen.findByText('ANA');
    fireEvent.change(screen.getByLabelText('Situação'), { target: { value: 'inativos' } });
    fireEvent.change(screen.getByLabelText('Meta'), { target: { value: 'sem' } });
    expect(screen.getByRole('button', { name: 'Metas de CARLOS INATIVO' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Metas de DORA INATIVA' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Vendedor' }));
    fireEvent.click(screen.getByRole('option', { name: /BRUNO/ }));
    expect(screen.queryByRole('button', { name: 'Metas de ANA' })).toBeNull();
  });

  it('no vendedor: meses passados só leitura, ano anterior para consulta', async () => {
    renderizar();
    const j = await abrir('ANA');
    expect(await j.findByLabelText('Novembro')).toBeTruthy();
    expect(j.queryByLabelText('Maio')).toBeNull();
    expect(j.getByText('75% da equipe')).toBeTruthy();
    fireEvent.click(j.getByRole('button', { name: 'Ano anterior' }));
    expect(await j.findByText(/R\$\s333,00/, { selector: 'span' })).toBeTruthy();
    expect(j.queryByRole('button', { name: 'Gravar no Sankhya' })).toBeNull();
    expect(j.queryByRole('button', { name: 'Gerar metas' })).toBeNull();
  });

  it('gera os meses do vendedor e grava só o que mudou', async () => {
    const salvar = vi.spyOn(api, 'salvarMetas').mockResolvedValue(
      ano(2026, 11, { 12: { 11: { valor: 50000 }, 12: { valor: 55000 } } }),
    );
    renderizar();
    const j = await abrir('BRUNO');
    fireEvent.click(await j.findByRole('button', { name: 'Gerar metas' }));
    fireEvent.click(j.getByRole('button', { name: 'Preencher meses' }));
    expect(j.getByRole('alert').textContent).toMatch(/primeiro mês/);
    fireEvent.change(j.getByLabelText('Meta do primeiro mês (R$)'), { target: { value: '50.000,00' } });
    fireEvent.change(j.getByLabelText('Aumento a cada mês'), { target: { value: 'percentual' } });
    fireEvent.change(j.getByLabelText('Acréscimo (%)'), { target: { value: '10' } });
    fireEvent.click(j.getByRole('button', { name: 'Preencher meses' }));
    expect((j.getByLabelText('Dezembro') as HTMLInputElement).value).toBe('55.000,00');
    expect((j.getByRole('button', { name: 'Ano anterior' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(j.getByRole('button', { name: 'Gravar no Sankhya' }));
    expect(await j.findByText('Metas de 2026 gravadas no Sankhya.')).toBeTruthy();
    expect(salvar.mock.calls[0][0]).toEqual({
      ano: 2026,
      metas: [{ codvend: 12, mes: 12, valor: 55000, anterior: 0 }],
    });
  });

  it('conflito: mostra o aviso, relê e tenta com o valor novo', async () => {
    const salvar = vi.spyOn(api, 'salvarMetas').mockRejectedValue(erroApi('Uma meta mudou no Sankhya'));
    renderizar();
    const j = await abrir('BRUNO');
    const campo = await j.findByLabelText('Novembro');
    fireEvent.change(campo, { target: { value: 'abc' } });
    fireEvent.click(j.getByRole('button', { name: 'Gravar no Sankhya' }));
    expect(j.getByRole('alert').textContent).toMatch(/novembro/);
    expect(salvar).not.toHaveBeenCalled();
    vi.mocked(api.listMetas).mockResolvedValue(ano(2026, 11, { 12: { 11: { valor: 7 } } }));
    fireEvent.change(campo, { target: { value: '' } });
    fireEvent.click(j.getByRole('button', { name: 'Gravar no Sankhya' }));
    expect(await j.findByText('Uma meta mudou no Sankhya')).toBeTruthy();
    await j.findByText(/Era R\$\s7,00/);
    fireEvent.click(j.getByRole('button', { name: 'Gravar no Sankhya' }));
    await waitFor(() => expect(salvar).toHaveBeenCalledTimes(2));
    expect(salvar.mock.calls[1][0].metas).toEqual([{ codvend: 12, mes: 11, valor: 0, anterior: 7 }]);
  });

  it('pergunta antes de sair sem gravar', async () => {
    renderizar();
    const j = await abrir('ANA');
    fireEvent.change(await j.findByLabelText('Dezembro'), { target: { value: '5' } });
    fireEvent.click(j.getAllByRole('button', { name: 'Fechar' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Sair sem gravar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it.each([
    ['Partes iguais', [50, 50]],
    ['Pelos percentuais que já estão no Sankhya', [60, 40]],
  ])('gera para a equipe: %s', async (modo, [ana, bruno]) => {
    const salvar = vi.spyOn(api, 'salvarMetas').mockResolvedValue(ano(2026, 11, {}));
    renderizar();
    await screen.findByText('ANA');
    fireEvent.click(screen.getByRole('button', { name: 'Gerar metas' }));
    const j = within(await screen.findByRole('dialog'));
    fireEvent.change(j.getByLabelText('A partir de'), { target: { value: '12' } });
    fireEvent.change(j.getByLabelText(/Meta da equipe/), { target: { value: '100' } });
    fireEvent.click(j.getByLabelText(modo));
    fireEvent.click(j.getByRole('button', { name: 'Gravar no Sankhya' }));
    expect(await screen.findByText(/Metas de dezembro de 2026 gravadas no Sankhya para 2 vendedores/)).toBeTruthy();
    expect(salvar.mock.calls[0][0].metas).toEqual([
      { codvend: 9, mes: 12, valor: ana, anterior: 0 },
      { codvend: 12, mes: 12, valor: bruno, anterior: 0 },
    ]);
  });

  it('gera só um mês e mantém o que já está cadastrado', async () => {
    const salvar = vi.spyOn(api, 'salvarMetas').mockResolvedValue(ano(2026, 11, {}));
    vi.mocked(api.listMetas).mockResolvedValue(ano(2026, 11, { 9: { 11: { valor: 70 } } }));
    renderizar();
    await screen.findByText('ANA');
    fireEvent.click(screen.getByRole('button', { name: 'Gerar metas' }));
    const j = within(await screen.findByRole('dialog'));
    fireEvent.change(j.getByLabelText('Até'), { target: { value: '11' } });
    expect(j.queryByLabelText('Aumento a cada mês')).toBeNull();
    fireEvent.change(j.getByLabelText(/Meta da equipe/), { target: { value: '100' } });
    fireEvent.click(j.getByRole('button', { name: 'Gravar no Sankhya' }));
    expect(await screen.findByText(/Metas de novembro de 2026 gravadas no Sankhya para 1 vendedor\./)).toBeTruthy();
    expect(salvar.mock.calls[0][0].metas).toEqual([{ codvend: 12, mes: 11, valor: 30, anterior: 0 }]);
  });

  it('no vendedor, gerar não mexe nos meses que já têm meta', async () => {
    renderizar();
    const j = await abrir('ANA');
    fireEvent.click(await j.findByRole('button', { name: 'Gerar metas' }));
    fireEvent.change(j.getByLabelText('Meta do primeiro mês (R$)'), { target: { value: '10' } });
    fireEvent.click(j.getByRole('button', { name: 'Preencher meses' }));
    expect((j.getByLabelText('Novembro') as HTMLInputElement).value).toBe('150.000,00');
    expect((j.getByLabelText('Dezembro') as HTMLInputElement).value).toBe('10,00');
    fireEvent.click(j.getByRole('button', { name: 'Desfazer' }));
    fireEvent.click(j.getByRole('button', { name: 'Gerar metas' }));
    fireEvent.change(j.getByLabelText('Até'), { target: { value: '11' } });
    fireEvent.change(j.getByLabelText('Meta do primeiro mês (R$)'), { target: { value: '10' } });
    fireEvent.click(j.getByRole('button', { name: 'Preencher meses' }));
    expect(j.getByRole('alert').textContent).toMatch(/já têm meta/);
    fireEvent.click(j.getByLabelText('Manter as metas já cadastradas'));
    fireEvent.click(j.getByRole('button', { name: 'Preencher meses' }));
    expect((j.getByLabelText('Novembro') as HTMLInputElement).value).toBe('10,00');
  });

  it('nova meta: um vendedor, um mês; avisa quando já existe', async () => {
    const salvar = vi.spyOn(api, 'salvarMetas').mockResolvedValue(ano(2026, 11, {}));
    renderizar();
    await screen.findByText('ANA');
    fireEvent.click(screen.getByRole('button', { name: 'Nova meta' }));
    const j = within(await screen.findByRole('dialog'));
    fireEvent.click(j.getByRole('button', { name: 'Gravar no Sankhya' }));
    expect(j.getByRole('alert').textContent).toBe('Escolha o vendedor.');
    fireEvent.click(j.getByRole('combobox', { name: 'Vendedor' }));
    fireEvent.click(j.getByRole('option', { name: /BRUNO/ }));
    expect(j.getByRole('status').textContent).toMatch(/50\.000,00 em novembro/);
    fireEvent.change(j.getByLabelText('Mês'), { target: { value: '12' } });
    expect(j.queryByRole('status')).toBeNull();
    fireEvent.change(j.getByLabelText('Meta (R$)'), { target: { value: '1.500' } });
    fireEvent.click(j.getByRole('button', { name: 'Gravar no Sankhya' }));
    expect(await screen.findByText(/Meta de BRUNO em dezembro de 2026/)).toBeTruthy();
    expect(salvar.mock.calls[0][0]).toEqual({ ano: 2026, metas: [{ codvend: 12, mes: 12, valor: 1500, anterior: 0 }] });
  });

  it('sem permissão de metas, só consulta', async () => {
    renderizar('supervisor', ['admin.usuarios.ver']);
    const j = await abrir('ANA');
    expect(await j.findByText(/R\$\s150\.000,00/)).toBeTruthy();
    expect(j.queryByLabelText('Novembro')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Gerar metas' })).toBeNull();
  });

  it('erro ao carregar as metas', async () => {
    vi.mocked(api.listMetas).mockRejectedValue(erroApi('Falhou'));
    renderizar();
    expect(await screen.findByText('Não foi possível carregar as metas: Falhou')).toBeTruthy();
  });
});
