import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FreteSankhyaPage from './FreteSankhyaPage';
import * as api from '../../lib/api';

const TABELAS: api.TabelaFreteErp[] = [
  {
    nucfr: 4,
    descricao: 'AGUIA TRANSPORTES',
    observacao: null,
    transportadoras: [{ codparc: 500, nome: 'AGUIA TRANSPORTES LTDA', ativo: true }],
    regioes: [],
    rotas: [
      {
        codevento: 1,
        evento: 'Frete',
        codcidorig: 1,
        cidade_origem: 'Goiania',
        uforig: null,
        codciddest: 258,
        cidade_destino: 'Santa Helena de Goiás',
        ufdest: null,
        codregdest: null,
        codparcdest: null,
        obrigatorio: true,
        valor: null,
        percentual: 1.8,
        vlrmin: 17,
        formula: null,
        prazo: '1 dia',
        via: 'Rodoviário',
      },
      {
        codevento: 1,
        evento: 'Frete',
        codcidorig: 1,
        cidade_origem: 'Goiania',
        uforig: null,
        codciddest: 4,
        cidade_destino: 'Acreuna',
        ufdest: null,
        codregdest: null,
        codparcdest: null,
        obrigatorio: false,
        valor: null,
        percentual: 1.4,
        vlrmin: 20,
        formula: 'IF(VLRNOTA<=200 , 28.87 , 32)',
        prazo: '72 horas',
        via: null,
      },
    ],
  },
  {
    nucfr: 115,
    descricao: 'RETIRA',
    observacao: 'Cliente retira',
    transportadoras: [],
    regioes: [],
    rotas: [],
  },
];

function renderizar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <FreteSankhyaPage />
    </QueryClientProvider>,
  );
}

describe('FreteSankhyaPage', () => {
  beforeEach(() => {
    vi.spyOn(api, 'listTabelasFreteErp').mockResolvedValue({ tabelas: TABELAS });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lista tabelas e transportadoras do Sankhya e avisa que o cadastro é no ERP', async () => {
    renderizar();
    expect(await screen.findByText('AGUIA TRANSPORTES')).toBeTruthy();
    expect(screen.getByText(/AGUIA TRANSPORTES LTDA \(500\)/)).toBeTruthy();
    expect(screen.getByText(/Sem transportadora/)).toBeTruthy();
    expect(screen.getByText(/Somente leitura/)).toBeTruthy();
    expect(screen.getByText(/Tabelas para cálculo de frete/)).toBeTruthy();
    expect(screen.getByText(/2 de 2 tabelas · 2 rotas/)).toBeTruthy();
  });

  it('não tem botão de criar, editar nem remover', async () => {
    renderizar();
    await screen.findByText('AGUIA TRANSPORTES');
    const botoes = screen.getAllByRole('button').map((b) => b.textContent);
    expect(botoes).toEqual(['Ver rotas']);
  });

  it('mostra as rotas com cálculo, mínimo e prazo', async () => {
    renderizar();
    fireEvent.click(await screen.findByText('Ver rotas'));
    expect(screen.getByText('Santa Helena de Goiás (258)')).toBeTruthy();
    expect(screen.getByText('1,8% da nota')).toBeTruthy();
    expect(screen.getByText(/R\$\s17,00/)).toBeTruthy();
    expect(screen.getByText('IF(VLRNOTA<=200 , 28.87 , 32)')).toBeTruthy();
    expect(screen.getByText('72 horas')).toBeTruthy();
  });

  it('busca por transportadora ou cidade', async () => {
    renderizar();
    await screen.findByText('AGUIA TRANSPORTES');
    fireEvent.change(screen.getByLabelText('Buscar'), { target: { value: 'acreuna' } });
    expect(screen.getByText(/1 de 2 tabelas/)).toBeTruthy();
    expect(screen.queryByText('RETIRA')).toBeNull();
  });

  it('erro do ERP aparece na tela', async () => {
    vi.mocked(api.listTabelasFreteErp).mockRejectedValue({
      response: { data: { status: 'error', error: 'Gateway fora' } },
    });
    renderizar();
    expect(await screen.findByText(/Não foi possível ler as tabelas de frete do Sankhya: Gateway fora/)).toBeTruthy();
  });
});
