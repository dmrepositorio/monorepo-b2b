import {
  corpoConector,
  erroConector,
  lerCotacoes,
  transportadoraDoServico,
} from './conectores-frete';
import { ConectoresFreteService } from './conectores-frete.service';
import { CONFIG_FRETE_PADRAO, ConfigFrete, FreteConfigService, conectorPadrao, lerConfigFrete } from './frete-config.service';
import { lerItensFrete, volumesDoPedido } from './frete-volumes';
import { CODPARC_A_COMBINAR, CODPARC_RETIRADA, FreteService } from './frete.service';
import { GO, SANTA_HELENA, montar as montarBase } from './testing/frete-fixtures';

/** Resposta do Melhor Envio no formato da documentação (preço em texto). */
const RESPOSTA_ME = [
  {
    id: 1,
    name: 'PAC',
    price: '37.79',
    custom_price: '35.10',
    delivery_time: 6,
    custom_delivery_time: 7,
    company: { id: 1, name: 'Correios' },
  },
  {
    id: 2,
    name: 'SEDEX',
    price: '60.00',
    custom_price: '58.00',
    delivery_time: 2,
    custom_delivery_time: 2,
    company: { id: 1, name: 'Correios' },
  },
  { id: 3, name: '.Package', price: '41.00', custom_price: '41.00', delivery_time: 5, company: { id: 2, name: 'Jadlog' } },
  { id: 17, name: 'Loggi', error: 'Transportadora não atende este trecho.', company: { id: 14, name: 'Loggi' } },
];

/** Resposta do SuperFrete (preço em número; erro sem preço). */
const RESPOSTA_SF = [
  { id: 1, name: 'PAC', price: 33.9, delivery_time: 6, company: { id: 1, name: 'Correios' }, has_error: false },
  {
    id: 31,
    name: 'LOGGI Econômico',
    error: 'Valor segurado ultrapassa o limite máximo de R$ 3000,00',
    company: { id: 14, name: 'loggi' },
  },
];

const VOLUMES = [{ id: '10', quantidade: 2, altura: 9.5, largura: 15, comprimento: 20.2, peso: 1.5, valor: 50 }];

describe('conectores de frete: corpo e resposta', () => {
  it('Melhor Envio: products em cm inteiros, seguro por unidade, serviços só se escolhidos', () => {
    const corpo = corpoConector('melhor_envio', {
      cepOrigem: '74000000',
      cepDestino: '75920000',
      volumes: VOLUMES,
      servicos: '',
    });
    expect(corpo).toEqual({
      from: { postal_code: '74000000' },
      to: { postal_code: '75920000' },
      products: [{ id: '10', width: 15, height: 10, length: 21, weight: 1.5, insurance_value: 50, quantity: 2 }],
      options: { receipt: false, own_hand: false },
    });
    expect(corpoConector('melhor_envio', { cepOrigem: '1', cepDestino: '2', volumes: VOLUMES, servicos: '1,2' })).toEqual(
      expect.objectContaining({ services: '1,2' }),
    );
  });

  it('SuperFrete: services obrigatório (padrão se vazio) e seguro do pedido todo', () => {
    const corpo = corpoConector('superfrete', { cepOrigem: '74000000', cepDestino: '75920000', volumes: VOLUMES, servicos: '' });
    expect(corpo).toEqual({
      from: { postal_code: '74000000' },
      to: { postal_code: '75920000' },
      services: '1,2,17,3,31',
      options: { own_hand: false, receipt: false, insurance_value: 100, use_insurance_value: true },
      products: [{ quantity: 2, height: 10, width: 15, length: 21, weight: 1.5 }],
    });
  });

  it('lê custom_price do Melhor Envio e o erro por serviço', () => {
    expect(lerCotacoes('melhor_envio', RESPOSTA_ME)).toEqual([
      { servico_id: 1, servico: 'PAC', empresa: 'Correios', valor: 35.1, prazo_dias: 7, erro: null },
      { servico_id: 2, servico: 'SEDEX', empresa: 'Correios', valor: 58, prazo_dias: 2, erro: null },
      { servico_id: 3, servico: '.Package', empresa: 'Jadlog', valor: 41, prazo_dias: 5, erro: null },
      {
        servico_id: 17,
        servico: 'Loggi',
        empresa: 'Loggi',
        valor: null,
        prazo_dias: null,
        erro: 'Transportadora não atende este trecho.',
      },
    ]);
    expect(lerCotacoes('superfrete', RESPOSTA_SF)[1]).toEqual(
      expect.objectContaining({ valor: null, erro: 'Valor segurado ultrapassa o limite máximo de R$ 3000,00' }),
    );
    expect(lerCotacoes('superfrete', { message: 'x' })).toEqual([]);
  });

  it('mensagem de erro da API em uma linha', () => {
    expect(
      erroConector(422, { message: 'The given data was invalid.', errors: { 'from.postal_code': ['O campo é obrigatório.'] } }),
    ).toBe('The given data was invalid. O campo é obrigatório.');
    expect(erroConector(500, null)).toBe('HTTP 500');
  });

  it('empresa do conector vira a transportadora do ERP (sem acento e sem caixa)', () => {
    const mapa = [
      { empresa: 'Correios', codparctransp: 700 },
      { empresa: 'JADLOG', codparctransp: 701 },
    ];
    expect(transportadoraDoServico('Correios', mapa, null)).toBe(700);
    expect(transportadoraDoServico('jadlog', mapa, null)).toBe(701);
    expect(transportadoraDoServico('Loggi', mapa, null)).toBeNull();
    expect(transportadoraDoServico('Loggi', mapa, 799)).toBe(799);
    expect(transportadoraDoServico('', mapa, null)).toBeNull();
  });
});

describe('volumes do pedido', () => {
  it('lê codprod:qtd[:codvol] e recusa item inválido', () => {
    expect(lerItensFrete('10:2, 11:1.5:cx')).toEqual([
      { codprod: 10, qtd: 2, codvol: null },
      { codprod: 11, qtd: 1.5, codvol: 'CX' },
    ]);
    expect(lerItensFrete(undefined)).toEqual([]);
    expect(lerItensFrete('10:0')).toBeNull();
    expect(lerItensFrete('abc')).toBeNull();
    expect(lerItensFrete(Array.from({ length: 201 }, (_, i) => `${i + 1}:1`).join(','))).toBeNull();
  });

  it('peso pelo fator da unidade, medidas em cm e caixa padrão sem medida', () => {
    const r = volumesDoPedido(
      [
        { codprod: 10, qtd: 2, codvol: 'CX' },
        { codprod: 11, qtd: 3 },
        { codprod: 12, qtd: 1 },
      ],
      [
        { codprod: 10, pesobruto: 0.5, altura: 95, largura: 150, espessura: 200 },
        { codprod: 11, pesobruto: 2, altura: null, largura: null, espessura: null },
        { codprod: 12, pesobruto: null, altura: 10, largura: 10, espessura: 10 },
      ],
      [{ codprod: 10, codvol: 'CX', descrvol: 'Caixa', fator: 12, multipvlr: 1 }],
      270,
      { altura: 10, largura: 15, comprimento: 20 },
    );
    // 2 CX × 12 × 0,5 kg + 3 × 2 kg = 18 kg; produto 12 sem peso.
    expect(r.peso).toBe(18);
    expect(r.semPeso).toEqual([12]);
    expect(r.volumes).toEqual([
      // 270 / (24 + 3 + 1) unidades = 9,642857…
      { id: '10', quantidade: 24, altura: 9.5, largura: 15, comprimento: 20, peso: 0.5, valor: 270 / 28 },
      { id: '11', quantidade: 3, altura: 10, largura: 15, comprimento: 20, peso: 2, valor: 270 / 28 },
    ]);
  });
});

describe('configuração dos conectores, retirada e a combinar', () => {
  it('saneia o que vem do painel', () => {
    const c = lerConfigFrete(
      JSON.stringify({
        conectores: [
          {
            id: 'superfrete',
            ativo: true,
            cepOrigem: '74.000-000',
            servicos: '1, 2,x,99999',
            ajustePct: 9999,
            prazoExtra: 2.4,
            pesoMax: 0,
            caixa: { altura: 0 },
            mapa: [{ empresa: ' Correios ', codparctransp: 700 }, { empresa: '', codparctransp: 1 }, { empresa: 'x', codparctransp: -3 }],
            codparcPadrao: 'abc',
          },
          { id: 'outro', ativo: true },
        ],
        retirada: { ativo: true, descricao: '  Rua A, 8h às 17h ' },
        aCombinar: { ativo: true, quando: 'qualquer' },
      }),
    );
    expect(c.conectores).toEqual([
      conectorPadrao('melhor_envio'),
      {
        id: 'superfrete',
        ativo: true,
        servicos: '1,2',
        ajustePct: 500,
        prazoExtra: 2,
        pesoMax: 0.1,
        caixa: { altura: 1, largura: 15, comprimento: 20 },
        mapa: [{ empresa: 'Correios', codparctransp: 700 }],
        codparcPadrao: null,
      },
    ]);
    expect(c.retirada).toEqual({ ativo: true, descricao: 'Rua A, 8h às 17h' });
    expect(c.aCombinar).toEqual({ ativo: true, quando: 'sem_opcao', descricao: '' });
  });

  function servico(atual: Partial<ConfigFrete> | null = null) {
    const prisma = {
      settings: {
        findUnique: jest.fn(async () => (atual ? { valor: JSON.stringify({ ...CONFIG_FRETE_PADRAO, ...atual }) } : null)),
        upsert: jest.fn(async () => undefined),
      },
    };
    return { svc: new FreteConfigService(prisma as any), prisma };
  }

  it('só retirada ou só a combinar já basta como fonte', async () => {
    const { svc } = servico();
    await expect(
      svc.salvar({ sankhya: false, proprio: 'desligado', retirada: { ativo: true, descricao: '' } }),
    ).resolves.toEqual(expect.objectContaining({ sankhya: false }));
  });

  it('conector ligado exige transportadora do ERP (a origem é o CEP da empresa)', async () => {
    const { svc } = servico();
    const ligado = { ...conectorPadrao('melhor_envio'), ativo: true };
    await expect(svc.salvar({ conectores: [ligado] })).rejects.toThrow('transportadora do ERP');
    await expect(
      svc.salvar({ conectores: [{ ...ligado, codparcPadrao: 700 }] }),
    ).resolves.toEqual(expect.objectContaining({ conectores: expect.any(Array) }));
  });

  it('campo que não vem fica como estava', async () => {
    const { svc, prisma } = servico({ retirada: { ativo: true, descricao: 'Galpão 2' } });
    const salvo = await svc.salvar({ simulacaoErp: true });
    expect(salvo.retirada).toEqual({ ativo: true, descricao: 'Galpão 2' });
    expect(salvo.simulacaoErp).toBe(true);
    expect(prisma.settings.upsert).toHaveBeenCalled();
  });
});

describe('empresa do conector → transportadora do ERP', () => {
  it('J&T e JeT são a mesma; Azul Cargo casa com Azul Cargo Express; sem mapa, a padrão', () => {
    const mapa = [
      { empresa: 'J&T', codparctransp: 1 },
      { empresa: 'Azul Cargo', codparctransp: 2 },
    ];
    expect(transportadoraDoServico('JeT', mapa, 9)).toBe(1);
    expect(transportadoraDoServico('J&T Express', mapa, 9)).toBe(1);
    expect(transportadoraDoServico('Azul Cargo Express', mapa, 9)).toBe(2);
    expect(transportadoraDoServico('Total Express', mapa, 9)).toBe(9);
  });
});

describe('peso estimado (produto sem peso bruto)', () => {
  const caixa = { altura: 10, largura: 15, comprimento: 20 };
  const semPeso = (codprod: number, extra: Record<string, unknown> = {}) => ({
    codprod,
    pesobruto: null,
    altura: null,
    largura: null,
    espessura: null,
    ...extra,
  });

  it('usa o líquido, senão o do grupo, senão o padrão, e diz de onde veio', () => {
    const r = volumesDoPedido(
      [
        { codprod: 1, qtd: 2 },
        { codprod: 2, qtd: 1 },
        { codprod: 3, qtd: 4 },
        { codprod: 4, qtd: 1 },
      ],
      [
        semPeso(1, { pesoliq: 0.8, codgrupoprod: 50 }),
        semPeso(2, { codgrupoprod: 50 }),
        semPeso(3, { codgrupoprod: 99 }),
        { codprod: 4, codgrupoprod: 50, pesobruto: 3, altura: null, largura: null, espessura: null },
      ],
      [],
      0,
      caixa,
      { porGrupo: [{ codgrupoprod: 50, peso: 1.2 }], padrao: 0.25 },
    );
    expect(r.semPeso).toEqual([]);
    expect(r.estimados).toEqual([
      { codprod: 1, fonte: 'liquido', peso: 0.8 },
      { codprod: 2, fonte: 'grupo', peso: 1.2 },
      { codprod: 3, fonte: 'padrao', peso: 0.25 },
    ]);
    // 2 × 0,8 + 1,2 + 4 × 0,25 + 3 = 6,8 kg
    expect(r.peso).toBe(6.8);
    expect(r.volumes.map((v) => v.peso)).toEqual([0.8, 1.2, 0.25, 3]);
  });

  it('sem nenhuma reserva, o produto fica sem peso', () => {
    const r = volumesDoPedido([{ codprod: 1, qtd: 1 }], [semPeso(1, { codgrupoprod: 50 })], [], 0, caixa);
    expect(r.semPeso).toEqual([1]);
    expect(r.estimados).toEqual([]);
    // produto fora do cadastro também
    const r2 = volumesDoPedido([{ codprod: 9, qtd: 1 }], [], [], 0, caixa, { porGrupo: [], padrao: 0.5 });
    expect(r2.estimados).toEqual([{ codprod: 9, fonte: 'padrao', peso: 0.5 }]);
  });

  it('a configuração limpa grupos repetidos, pesos inválidos e o acréscimo', () => {
    const c = lerConfigFrete(
      JSON.stringify({
        peso: {
          porGrupo: [
            { codgrupoprod: 50, peso: 1.2 },
            { codgrupoprod: 50, peso: 9 },
            { codgrupoprod: 'x', peso: 1 },
            { codgrupoprod: 60, peso: 0 },
            { codgrupoprod: 70, peso: '2.5' },
          ],
          padrao: -1,
          acrescimoEstimadoPct: 999,
        },
      }),
    );
    expect(c.peso).toEqual({
      porGrupo: [
        { codgrupoprod: 50, peso: 1.2 },
        { codgrupoprod: 70, peso: 2.5 },
      ],
      padrao: null,
      acrescimoEstimadoPct: 200,
    });
    expect(lerConfigFrete(null).peso).toEqual({ porGrupo: [], padrao: null, acrescimoEstimadoPct: 0 });
  });
});

describe('frete: conectores, retirada e a combinar no cálculo', () => {
  const MEDIDAS = [{ codprod: 10, pesobruto: 1.5, altura: 100, largura: 150, espessura: 200 }];

  function montar(config: Partial<ConfigFrete>, opts: { semRota?: boolean; cotar?: jest.Mock } = {}) {
    const base = montarBase();
    if (opts.semRota) base.erp.rotasPara.mockResolvedValue([]);
    base.erp.destinoParceiro.mockImplementation(async (codparc: number) => ({
      codparc,
      codcid: SANTA_HELENA,
      coduf: GO,
      codparctransp: null,
      cep: '75920000',
    }) as any);
    const cfg = { ler: jest.fn(async () => ({ ...CONFIG_FRETE_PADRAO, ...config })) };
    const regras = { ativas: jest.fn(async () => []) };
    const comercial = {
      transportadoras: jest.fn(async () => [
        { codparc: 700, nomeparc: 'CORREIOS', razaosocial: null, cgc_cpf: null },
        { codparc: 701, nomeparc: 'JADLOG', razaosocial: null, cgc_cpf: null },
      ]),
    };
    const cotar =
      opts.cotar ??
      jest.fn(async (id: string) => ({
        ok: true,
        cotacoes: lerCotacoes(id as any, id === 'melhor_envio' ? RESPOSTA_ME : RESPOSTA_SF),
      }));
    const conectores = { cotar };
    const catalogo = {
      medidas: jest.fn(async () => MEDIDAS),
      unidades: jest.fn(async () => []),
    };
    const svc = new FreteService(
      base.entrega as any,
      base.erp as any,
      cfg as any,
      regras as any,
      comercial as any,
      conectores as any,
      catalogo as any,
    );
    return { svc, cotar, catalogo };
  }

  const ME = {
    ...conectorPadrao('melhor_envio'),
    ativo: true,
    ajustePct: 10,
    prazoExtra: 1,
    mapa: [
      { empresa: 'Correios', codparctransp: 700 },
      { empresa: 'Jadlog', codparctransp: 701 },
    ],
  };
  const SF = { ...conectorPadrao('superfrete'), ativo: true, mapa: [{ empresa: 'Correios', codparctransp: 700 }] };

  it('peso estimado soma o acréscimo de segurança ao ajuste do conector', async () => {
    const { svc, catalogo } = montar({
      sankhya: false,
      proprio: 'desligado',
      conectores: [ME],
      peso: { porGrupo: [], padrao: 1.5, acrescimoEstimadoPct: 5 },
    });
    catalogo.medidas.mockResolvedValue([
      { codprod: 10, pesobruto: null, altura: 100, largura: 150, espessura: 200 },
    ] as any);
    const r = await svc.calcular(121, 100, undefined, { itens: [{ codprod: 10, qtd: 2 }] });
    expect(r.volumes).toEqual({
      peso: 3,
      sem_peso: [],
      produtos: 1,
      estimados: [{ codprod: 10, fonte: 'padrao', peso: 1.5 }],
    });
    const correios = r.opcoes.find((o) => o.codparc === 700)!;
    // 35,10 × (1 + 15%) = 40,365 → 40,37
    expect(correios.vlrfrete).toBe(40.37);
    expect(correios.calculo).toContain('(5% por peso estimado)');
  });

  it('origem é o CEP da empresa do pedido; empresa sem CEP não cota e diz o porquê', async () => {
    const { svc, cotar } = montar({ sankhya: false, proprio: 'desligado', conectores: [ME] });
    const erp = (svc as any).erp;
    await svc.calcular(121, 100, undefined, { codemp: 3, itens: [{ codprod: 10, qtd: 1 }] });
    expect(erp.empresaOrigem).toHaveBeenLastCalledWith(3);
    expect(cotar).toHaveBeenLastCalledWith('melhor_envio', expect.objectContaining({ cepOrigem: '74453400' }));

    cotar.mockClear();
    erp.empresaOrigem.mockResolvedValueOnce({ codemp: 3, nome: 'FILIAL', cep: null });
    const r = await svc.calcular(121, 100, undefined, { codemp: 3, itens: [{ codprod: 10, qtd: 1 }] });
    expect(cotar).not.toHaveBeenCalled();
    expect(r.conectores[0]).toEqual(
      expect.objectContaining({ cep_origem: null, erro: 'A empresa 3 (FILIAL) não tem CEP no cadastro do Sankhya.' }),
    );
  });

  it('Melhor Envio: uma opção por transportadora do ERP, a mais barata, com ajuste e prazo extra', async () => {
    const { svc, cotar } = montar({ sankhya: false, proprio: 'desligado', conectores: [ME] });
    const r = await svc.calcular(121, 100, undefined, { itens: [{ codprod: 10, qtd: 2 }] });
    expect(cotar).toHaveBeenCalledWith('melhor_envio', {
      cepOrigem: '74453400', // CEP da empresa vendedora no ERP
      cepDestino: '75920000',
      volumes: [{ id: '10', quantidade: 2, altura: 10, largura: 15, comprimento: 20, peso: 1.5, valor: 50 }],
      servicos: '',
    });
    expect(r.volumes).toEqual({ peso: 3, sem_peso: [], produtos: 1, estimados: [] });
    expect(r.opcoes).toEqual([
      expect.objectContaining({
        codparc: 700,
        nome: 'CORREIOS',
        vlrfrete: 38.61, // 35,10 + 10%
        prazo: '8 dias úteis', // 7 + 1
        origem: 'conector',
        conector: 'melhor_envio',
        servico: 'PAC',
        cif_fob: 'F',
      }),
      expect.objectContaining({ codparc: 701, nome: 'JADLOG', vlrfrete: 45.1, origem: 'conector' }),
    ]);
  });

  it('dois conectores: fica o mais barato por transportadora; o do Sankhya tem prioridade', async () => {
    const { svc } = montar({ conectores: [ME, SF] });
    const r = await svc.calcular(121, 100, undefined, { itens: [{ codprod: 10, qtd: 2 }] });
    const correios = r.opcoes.find((o) => o.codparc === 700);
    expect(correios).toEqual(expect.objectContaining({ conector: 'superfrete', vlrfrete: 33.9 }));
    expect(r.conectores.map((c) => [c.id, c.usado])).toEqual([
      ['melhor_envio', true],
      ['superfrete', true],
    ]);
    expect(r.opcoes.filter((o) => o.origem === 'sankhya').length).toBeGreaterThan(0);
  });

  it('não cota sem itens, com produto sem peso ou acima do peso máximo', async () => {
    const sem = montar({ conectores: [ME] });
    const a = await sem.svc.calcular(121, 100);
    expect(a.conectores[0].erro).toBe('O pedido não trouxe os itens (peso e medidas).');
    expect(sem.cotar).not.toHaveBeenCalled();

    const pesado = montar({ conectores: [{ ...ME, pesoMax: 2 }] });
    const b = await pesado.svc.calcular(121, 100, undefined, { itens: [{ codprod: 10, qtd: 2 }] });
    expect(b.conectores[0].erro).toBe('Pedido de 3 kg passa do limite de 2 kg.');

    const semPeso = montar({ conectores: [ME] });
    semPeso.catalogo.medidas.mockResolvedValue([{ codprod: 10, pesobruto: null, altura: null, largura: null, espessura: null }] as any);
    const c = await semPeso.svc.calcular(121, 100, undefined, { itens: [{ codprod: 10, qtd: 2 }] });
    expect(c.conectores[0].erro).toBe('Produto sem peso bruto no cadastro: 10.');
  });

  it('erro do conector não derruba as outras fontes', async () => {
    const cotar = jest.fn(async () => ({ ok: false, erro: 'Token inválido ou vencido.' }));
    const { svc } = montar({ conectores: [ME] }, { cotar });
    const r = await svc.calcular(121, 100, undefined, { itens: [{ codprod: 10, qtd: 2 }] });
    expect(r.conectores[0]).toEqual(expect.objectContaining({ usado: false, erro: 'Token inválido ou vencido.' }));
    expect(r.opcoes.length).toBeGreaterThan(0);
  });

  it('peso dos itens alimenta as fórmulas quando o peso não vem', async () => {
    const { svc, catalogo } = montar({});
    const r = await svc.calcular(121, 100, undefined, { itens: [{ codprod: 10, qtd: 4 }] });
    expect(catalogo.medidas).toHaveBeenCalledWith([10]);
    expect(r.volumes?.peso).toBe(6);
  });

  it('retirar no local sempre no fim; a combinar só sem outra opção (ou sempre)', async () => {
    const com = montar({ retirada: { ativo: true, descricao: '' }, aCombinar: { ativo: true, quando: 'sem_opcao', descricao: '' } });
    const a = await com.svc.calcular(121, 2000);
    expect(a.opcoes[a.opcoes.length - 1]).toEqual({
      codparc: CODPARC_RETIRADA,
      nome: 'Retirar no local',
      descricao: 'Você busca a mercadoria, sem custo de frete.',
      tipo: null,
      vlrfrete: 0,
      cif_fob: 'D',
      minimo_cif: 0,
      padrao: false,
      nucfr: null,
      prazo: null,
      calculo: 'retirada pelo cliente, sem frete',
      origem: 'retirada',
    });
    expect(a.opcoes.some((o) => o.codparc === CODPARC_A_COMBINAR)).toBe(false);

    const vazio = montar(
      { proprio: 'desligado', aCombinar: { ativo: true, quando: 'sem_opcao', descricao: 'Fale com o vendedor.' } },
      { semRota: true },
    );
    const b = await vazio.svc.calcular(121, 2000);
    expect(b.opcoes).toEqual([
      expect.objectContaining({ codparc: CODPARC_A_COMBINAR, nome: 'Frete a combinar', descricao: 'Fale com o vendedor.', origem: 'a_combinar' }),
    ]);

    const sempre = montar({ aCombinar: { ativo: true, quando: 'sempre', descricao: '' } });
    const c = await sempre.svc.calcular(121, 2000);
    expect(c.opcoes[c.opcoes.length - 1]?.codparc).toBe(CODPARC_A_COMBINAR);
  });
});

describe('ConectoresFreteService', () => {
  function servico(env: Record<string, string>, resposta: { status: number; corpo: unknown } | Error) {
    const svc = new ConectoresFreteService();
    svc.env = env;
    svc.fetch = jest.fn(async () => {
      if (resposta instanceof Error) throw resposta;
      return {
        ok: resposta.status < 400,
        status: resposta.status,
        json: async () => resposta.corpo,
      } as Response;
    }) as any;
    return svc;
  }
  const PEDIDO = { cepOrigem: '74000000', cepDestino: '75920000', volumes: VOLUMES, servicos: '' };

  it('sem token não chama; status não expõe o token', async () => {
    const svc = servico({}, { status: 200, corpo: [] });
    expect(await svc.cotar('melhor_envio', PEDIDO)).toEqual({ ok: false, erro: 'Token não configurado no servidor.' });
    expect(svc.fetch).not.toHaveBeenCalled();
    expect(svc.status('melhor_envio')).toEqual({ id: 'melhor_envio', configurado: false, ambiente: 'sandbox' });
  });

  it('chama o sandbox com token, User-Agent e corpo; produção pelo ambiente', async () => {
    const svc = servico(
      { MELHOR_ENVIO_TOKEN: 'tk', FRETE_USER_AGENT: 'B2B (suporte@exemplo.com)' },
      { status: 200, corpo: RESPOSTA_ME },
    );
    const r = await svc.cotar('melhor_envio', PEDIDO);
    expect(r).toEqual({ ok: true, cotacoes: lerCotacoes('melhor_envio', RESPOSTA_ME) });
    const [url, init] = (svc.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://sandbox.melhorenvio.com.br/api/v2/me/shipment/calculate');
    expect(init.headers).toEqual(
      expect.objectContaining({ Authorization: 'Bearer tk', 'User-Agent': 'B2B (suporte@exemplo.com)' }),
    );
    expect(JSON.parse(init.body)).toEqual(corpoConector('melhor_envio', PEDIDO));

    const prod = servico({ SUPERFRETE_TOKEN: 'x', SUPERFRETE_AMBIENTE: 'producao' }, { status: 200, corpo: [] });
    await prod.cotar('superfrete', PEDIDO);
    expect((prod.fetch as jest.Mock).mock.calls[0][0]).toBe('https://api.superfrete.com/api/v0/calculator');
  });

  it('401, 422 e falha de rede viram mensagem', async () => {
    expect(await servico({ SUPERFRETE_TOKEN: 'x' }, { status: 401, corpo: { message: 'Token inválida!' } }).cotar('superfrete', PEDIDO)).toEqual({
      ok: false,
      erro: 'Token inválido ou vencido.',
    });
    expect(
      await servico({ SUPERFRETE_TOKEN: 'x' }, { status: 400, corpo: { message: 'Ocorreu um ou mais erros.', errors: { x: ['CEP inválido.'] } } }).cotar(
        'superfrete',
        PEDIDO,
      ),
    ).toEqual({ ok: false, erro: 'Ocorreu um ou mais erros. CEP inválido.' });
    expect(await servico({ SUPERFRETE_TOKEN: 'x' }, new Error('boom')).cotar('superfrete', PEDIDO)).toEqual({
      ok: false,
      erro: 'Falha de conexão.',
    });
  });
});
