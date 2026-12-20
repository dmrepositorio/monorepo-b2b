import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FretePage, { csvSemPeso, precoTexto } from './FretePage';
import * as api from '../../lib/api';

const conector = (id: api.ConectorFreteId): api.ConfigConectorFrete => ({
  id,
  ativo: false,
  servicos: '',
  ajustePct: 0,
  prazoExtra: 0,
  pesoMax: 30,
  caixa: { altura: 10, largura: 15, comprimento: 20 },
  mapa: [],
  codparcPadrao: null,
});

const CONFIG: api.ConfigFrete = {
  sankhya: true,
  rotaSemFormula: 'percentual',
  simulacaoErp: false,
  proprio: 'reserva',
  conectores: [conector('melhor_envio'), conector('superfrete')],
  retirada: { ativo: false, descricao: '' },
  aCombinar: { ativo: false, quando: 'sem_opcao', descricao: '' },
  peso: { porGrupo: [], padrao: null, acrescimoEstimadoPct: 0 },
};

const SEM_PESO: api.ResumoSemPeso = {
  lidos: 1200,
  pendentes: 0,
  sem_peso: 2,
  sem_medidas: 40,
  total: 2,
  pagina: 1,
  por_pagina: 50,
  itens: [
    {
      codprod: 240,
      descrprod: 'PARAFUSO; SEXTAVADO "M8"',
      referencia: 'PS-8',
      marca: 'CISER',
      codgrupoprod: 1010100,
      grupo: 'FIXADORES',
      pesobruto: null,
      pesoliq: 0.012,
      altura: null,
      largura: null,
      espessura: null,
    },
    {
      codprod: 315,
      descrprod: 'ARRUELA',
      referencia: null,
      marca: null,
      codgrupoprod: null,
      grupo: null,
      pesobruto: null,
      pesoliq: null,
      altura: null,
      largura: null,
      espessura: null,
    },
  ],
};

const REGRA: api.RegraFreteB2b = {
  id: 7,
  codparctransp: 900,
  transportadora: 'FROTA PROPRIA',
  descricao: 'Entrega em 2 dias úteis',
  modalidade: 'Rodoviário',
  coduf: 4,
  codcid: null,
  cep_ini: null,
  cep_fim: null,
  valor_min: 0,
  valor_max: null,
  peso_min: 0,
  peso_max: 500,
  valor_fixo: 15,
  percentual: 0.6,
  valor_kg: 0,
  pedagio_100kg: 4.5,
  minimo: 30,
  gratis_acima: 5000,
  prazo_dias: 2,
  prioridade: 0,
  padrao: false,
  ativo: true,
};

function renderizar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <FretePage />
    </QueryClientProvider>,
  );
}

describe('FretePage', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getConfigFrete').mockResolvedValue(CONFIG);
    vi.spyOn(api, 'salvarConfigFrete').mockImplementation(async (c) => c);
    vi.spyOn(api, 'listRegrasFreteB2b').mockResolvedValue([REGRA]);
    vi.spyOn(api, 'listTabelasFreteErp').mockResolvedValue({ tabelas: [] });
    vi.spyOn(api, 'getOrigemFrete').mockResolvedValue({ codemp: 1, nome: 'SOCIAL', cep: '74453400', encontrada: true });
    vi.spyOn(api, 'getConectoresFrete').mockResolvedValue([
      { id: 'melhor_envio', configurado: true, ambiente: 'sandbox' },
      { id: 'superfrete', configurado: false, ambiente: 'sandbox' },
    ]);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('configuração: liga a simulação do Sankhya e salva', async () => {
    renderizar();
    const caixa = await screen.findByLabelText(/simulador do Sankhya quando o pedido já estiver no ERP/);
    fireEvent.click(caixa);
    fireEvent.click(screen.getByLabelText(/Sempre, junto com o Sankhya/));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(api.salvarConfigFrete).toHaveBeenCalledWith({ ...CONFIG, simulacaoErp: true, proprio: 'sempre' }),
    );
    expect(await screen.findByText(/Configuração salva/)).toBeTruthy();
  });

  it('frete próprio: lista as regras com destino, preço e grátis acima de', async () => {
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Frete próprio' }));
    const linha = (await screen.findByText('FROTA PROPRIA')).closest('tr')!;
    expect(within(linha).getByText('UF 4')).toBeTruthy();
    expect(within(linha).getByText(/R\$\s15,00 \+ 0,6% da nota \+ pedágio R\$\s4,50\/100 kg/)).toBeTruthy();
    expect(within(linha).getByText(/R\$\s5\.000,00/)).toBeTruthy();
    expect(within(linha).getByText('0 kg a 500 kg')).toBeTruthy();
  });

  it('frete próprio: nova regra exige a transportadora e envia os números', async () => {
    vi.spyOn(api, 'buscarTransportadoras').mockResolvedValue([
      { codparc: 900, nomeparc: 'FROTA PROPRIA', razaosocial: null, cgc_cpf: null },
    ]);
    const criar = vi.spyOn(api, 'criarRegraFreteB2b').mockResolvedValue(REGRA);
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Frete próprio' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Nova regra' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar regra' }));
    expect(await screen.findByText('Escolha a transportadora.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Buscar transportadora do ERP'), { target: { value: 'frota' } });
    fireEvent.click(await screen.findByRole('button', { name: /FROTA PROPRIA \(900\)/ }));
    fireEvent.change(screen.getByLabelText(/UF \(CODUF\)/), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/% da nota/), { target: { value: '1,5' } });
    fireEvent.change(screen.getByLabelText(/Frete mínimo/), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar regra' }));
    await waitFor(() => expect(criar).toHaveBeenCalled());
    expect(criar.mock.calls[0][0]).toEqual(
      expect.objectContaining({ codparctransp: 900, coduf: 4, percentual: 1.5, minimo: 30, gratis_acima: null, ativo: true }),
    );
  });

  it('simulador: mostra o que o cliente vê e a fonte de cada opção', async () => {
    vi.spyOn(api, 'simularFrete').mockResolvedValue({
      config: CONFIG,
      destino: { codparc: 121, codcid: 258, coduf: 4, cep: '75920000' },
      sankhya_erp: null,
      sankhya: { usado: false, opcoes: [], avisos: ['Tabela 8 ignorada: variável não suportada'] },
      proprio: {
        usado: true,
        opcoes: [],
      },
      volumes: null,
      conectores: [],
      opcoes: [
        {
          codparc: 900,
          nome: 'FROTA PROPRIA',
          descricao: null,
          tipo: null,
          vlrfrete: 30,
          cif_fob: 'F',
          minimo_cif: 5000,
          padrao: false,
          nucfr: null,
          prazo: '2 dias úteis',
          calculo: 'regra 7: 1.5% de 1000 = 15; abaixo do mínimo 30 → 30',
          origem: 'proprio',
          regra_id: 7,
        },
      ],
    });
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Simulador' }));
    fireEvent.change(screen.getByLabelText('Cliente (CODPARC)'), { target: { value: '121' } });
    fireEvent.change(screen.getByLabelText('Total do pedido (R$)'), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simular' }));
    expect(await screen.findByText(/regra 7: 1.5% de 1000/)).toBeTruthy();
    expect(vi.mocked(api.simularFrete).mock.calls[0][0]).toEqual({
      codparc: 121,
      total: 1000,
      peso: undefined,
      itens: undefined,
      codcid: undefined,
      nunota: undefined,
    });
    expect(screen.getByText('Frete próprio', { selector: 'td' })).toBeTruthy();
    expect(screen.getByText(/grátis a partir de/)).toBeTruthy();
    expect(screen.getByText(/Tabela 8 ignorada/)).toBeTruthy();
    expect(screen.getByText(/CEP 75920-000/)).toBeTruthy();
  });

  it('configuração: liga retirar no local e frete a combinar, com o texto para o cliente', async () => {
    renderizar();
    fireEvent.click(await screen.findByLabelText(/Oferecer "Retirar no local"/));
    const textos = screen.getAllByLabelText('Texto para o cliente');
    fireEvent.change(textos[0], { target: { value: 'Galpão 2, 8h às 17h' } });
    fireEvent.click(screen.getByLabelText(/Oferecer "Frete a combinar"/));
    fireEvent.click(screen.getByLabelText('Sempre, no fim da lista'));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(api.salvarConfigFrete).toHaveBeenCalled());
    expect(vi.mocked(api.salvarConfigFrete).mock.calls[0][0]).toEqual({
      ...CONFIG,
      retirada: { ativo: true, descricao: 'Galpão 2, 8h às 17h' },
      aCombinar: { ativo: true, quando: 'sempre', descricao: '' },
    });
  });

  it('conector: mostra o token do servidor e liga Correios a uma transportadora do ERP', async () => {
    vi.spyOn(api, 'buscarTransportadoras').mockResolvedValue([
      { codparc: 700, nomeparc: 'CORREIOS', razaosocial: null, cgc_cpf: null },
    ]);
    renderizar();
    expect(await screen.findByText(/Token configurado no servidor · ambiente: sandbox/)).toBeTruthy();
    expect((await screen.findByTestId('origem-conectores')).textContent).toContain('empresa 1 – SOCIAL, CEP 74453-400');
    expect(screen.getByText(/Sem token no servidor: peça ao suporte para configurar o token do SuperFrete/)).toBeTruthy();
    const me = screen.getByRole('group', { name: /Melhor Envio/ });
    fireEvent.click(within(me).getByLabelText('Cotar pelo Melhor Envio'));
    const ajuste = within(me).getByLabelText('Acréscimo/desconto (%)');
    fireEvent.change(ajuste, { target: { value: '10' } });
    fireEvent.blur(ajuste);
    fireEvent.change(within(me).getByLabelText('Transportadora do ERP para Correios'), { target: { value: 'corr' } });
    fireEvent.click(await within(me).findByRole('button', { name: /CORREIOS \(700\)/ }));
    expect(within(me).getByText('CORREIOS (700)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(api.salvarConfigFrete).toHaveBeenCalled());
    expect(vi.mocked(api.salvarConfigFrete).mock.calls[0][0].conectores![0]).toEqual({
      ...conector('melhor_envio'),
      ativo: true,
      ajustePct: 10,
      mapa: [{ empresa: 'Correios', codparctransp: 700 }],
    });
  });

  it('simulador: cotação do conector, itens e retirar no local', async () => {
    const opcao = (o: Partial<api.OpcaoFrete>): api.OpcaoFrete => ({
      codparc: 700,
      nome: 'CORREIOS',
      descricao: null,
      tipo: null,
      vlrfrete: 38.61,
      cif_fob: 'F',
      minimo_cif: 0,
      padrao: false,
      nucfr: null,
      prazo: '8 dias úteis',
      calculo: 'Melhor Envio, PAC: 35.1 + 10% = 38.61',
      origem: 'conector',
      conector: 'melhor_envio',
      servico: 'PAC',
      ...o,
    });
    vi.spyOn(api, 'simularFrete').mockResolvedValue({
      config: { ...CONFIG, conectores: [{ ...conector('melhor_envio'), ativo: true }, conector('superfrete')], retirada: { ativo: true, descricao: '' } },
      destino: { codparc: 121, codcid: 258, coduf: 4, cep: '75920000' },
      sankhya_erp: null,
      sankhya: { usado: false, opcoes: [], avisos: [] },
      proprio: null,
      volumes: { peso: 3, sem_peso: [], produtos: 1 },
      conectores: [
        {
          id: 'melhor_envio',
          usado: true,
          erro: null,
          cotacoes: [
            { servico_id: 1, servico: 'PAC', empresa: 'Correios', valor: 35.1, prazo_dias: 7, erro: null },
            { servico_id: 17, servico: 'Loggi', empresa: 'Loggi', valor: null, prazo_dias: null, erro: 'Não atende.' },
          ],
          opcoes: [opcao({})],
        },
      ],
      opcoes: [
        opcao({}),
        opcao({ codparc: -1, nome: 'Retirar no local', vlrfrete: 0, cif_fob: 'D', prazo: null, calculo: 'retirada pelo cliente, sem frete', origem: 'retirada', conector: undefined, servico: undefined }),
      ],
    });
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Simulador' }));
    fireEvent.change(screen.getByLabelText('Cliente (CODPARC)'), { target: { value: '121' } });
    fireEvent.change(screen.getByLabelText('Total do pedido (R$)'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText(/Itens/), { target: { value: '10:2, 11:1:CX' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simular' }));
    expect(await screen.findByText('Melhor Envio (PAC)')).toBeTruthy();
    expect(vi.mocked(api.simularFrete).mock.calls[0][0]).toEqual(expect.objectContaining({ itens: '10:2,11:1:CX' }));
    expect(screen.getByText('Sem frete (retira)')).toBeTruthy();
    expect(screen.getByText(/Loggi · Loggi: Não atende\./)).toBeTruthy();
    expect(screen.getByText(/1 produto\(s\) com peso, 3 kg/)).toBeTruthy();
  });

  it('configuração: peso padrão, acréscimo e peso por grupo', async () => {
    renderizar();
    fireEvent.change(await screen.findByLabelText('Peso padrão por unidade (kg)'), { target: { value: '0,5' } });
    fireEvent.change(screen.getByLabelText('Acréscimo no frete com peso estimado (%)'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Incluir grupo' }));
    expect(screen.getByText(/Informe o código do grupo e o peso/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Código do grupo'), { target: { value: '1010100' } });
    fireEvent.change(screen.getByLabelText('Peso por unidade (kg)'), { target: { value: '1,25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Incluir grupo' }));
    expect(screen.getByText('1,25 kg')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(api.salvarConfigFrete).toHaveBeenCalled());
    expect(vi.mocked(api.salvarConfigFrete).mock.calls[0][0].peso).toEqual({
      porGrupo: [{ codgrupoprod: 1010100, peso: 1.25 }],
      padrao: 0.5,
      acrescimoEstimadoPct: 10,
    });
  });

  it('produtos sem peso: totais, lista, filtro e página', async () => {
    const listar = vi.spyOn(api, 'listProdutosSemPeso').mockResolvedValue(SEM_PESO);
    renderizar();
    fireEvent.click(await screen.findByRole('button', { name: 'Produtos sem peso' }));
    expect(await screen.findByText(/de 1200 produtos lidos/)).toBeTruthy();
    expect(screen.getByText('1010100 – FIXADORES')).toBeTruthy();
    expect(screen.getByText('0,012 kg')).toBeTruthy();
    expect(listar).toHaveBeenLastCalledWith({ filtro: 'sem_peso', busca: undefined, grupo: undefined, pagina: 1, por_pagina: 50 });
    fireEvent.change(screen.getByLabelText('Mostrar'), { target: { value: 'sem_medidas' } });
    fireEvent.change(screen.getByLabelText('Grupo (código)'), { target: { value: '1010100' } });
    await waitFor(() =>
      expect(listar).toHaveBeenLastCalledWith({ filtro: 'sem_medidas', busca: undefined, grupo: 1010100, pagina: 1, por_pagina: 50 }),
    );
  });

  it('produtos sem peso: preencher grava no Sankhya só o que mudou, com o valor anterior', async () => {
    vi.spyOn(api, 'listProdutosSemPeso').mockResolvedValue(SEM_PESO);
    const gravar = vi
      .spyOn(api, 'gravarMedidasProduto')
      .mockResolvedValue({ alterado: true, produto: null });
    renderizar();
    fireEvent.click(await screen.findByRole('button', { name: 'Produtos sem peso' }));
    const linha = (await screen.findByText(/PARAFUSO; SEXTAVADO/)).closest('tr')!;
    fireEvent.click(within(linha).getByRole('button', { name: 'Preencher' }));
    const janela = await screen.findByRole('dialog');
    fireEvent.change(within(janela).getByLabelText('Peso bruto (kg)'), { target: { value: '0,02' } });
    fireEvent.change(within(janela).getByLabelText('Altura (mm)'), { target: { value: '8' } });
    fireEvent.click(within(janela).getByRole('button', { name: 'Gravar no Sankhya' }));
    await waitFor(() =>
      expect(gravar).toHaveBeenCalledWith(240, { pesobruto: 0.02, altura: 8 }, { pesobruto: null, altura: null }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('produtos sem peso: preencher recusa valor inválido sem chamar a API', async () => {
    vi.spyOn(api, 'listProdutosSemPeso').mockResolvedValue(SEM_PESO);
    const gravar = vi.spyOn(api, 'gravarMedidasProduto');
    renderizar();
    fireEvent.click(await screen.findByRole('button', { name: 'Produtos sem peso' }));
    const linha = (await screen.findByText('ARRUELA')).closest('tr')!;
    fireEvent.click(within(linha).getByRole('button', { name: 'Preencher' }));
    const janela = await screen.findByRole('dialog');
    fireEvent.change(within(janela).getByLabelText('Peso bruto (kg)'), { target: { value: '0' } });
    fireEvent.click(within(janela).getByRole('button', { name: 'Gravar no Sankhya' }));
    expect(await within(janela).findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Peso bruto: informe um número maior que zero.')).toBeTruthy();
    expect(gravar).not.toHaveBeenCalled();
  });

  it('produtos sem peso: CSV com ; e aspas', () => {
    const csv = csvSemPeso(SEM_PESO.itens).split('\r\n');
    expect(csv[0]).toBe(
      'Código;Descrição;Referência;Marca;Grupo;Nome do grupo;Peso bruto (kg);Peso líquido (kg);Altura (mm);Largura (mm);Espessura (mm)',
    );
    expect(csv[1]).toBe('240;"PARAFUSO; SEXTAVADO ""M8""";PS-8;CISER;1010100;FIXADORES;;0,012;;;');
    expect(csv[2]).toBe('315;ARRUELA;;;;;;;;;');
  });

  it('tabelas do Sankhya ficam em aba própria, só leitura', async () => {
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Tabelas do Sankhya' }));
    expect(await screen.findByText(/Somente leitura/)).toBeTruthy();
  });

  it('texto do preço', () => {
    expect(precoTexto({ valor_fixo: 0, percentual: 0, valor_kg: 0, pedagio_100kg: 0 })).toBe('R$ 0,00');
  });
});
