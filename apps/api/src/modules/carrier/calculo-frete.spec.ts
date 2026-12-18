import {
  RotaFreteErp,
  freteDasTabelas,
  indiceRegioes,
  menorPorTransportadora,
  prazoTexto,
  rotasEscolhidas,
  trechosDaRota,
  valorDaRota,
} from './calculo-frete';

const GO = 4;
const GOIANIA = 1;
const SANTA_HELENA = 258;
const RIO_VERDE = 300;
const origem = { codparc: 0, codcid: GOIANIA, coduf: GO };
const destino = { codparc: 121, codcid: SANTA_HELENA, coduf: GO };

const rota = (r: Partial<RotaFreteErp>): RotaFreteErp => ({
  nucfr: 1,
  codevento: 1,
  descrevento: 'Frete',
  uforig: 0,
  ufdest: 0,
  codcidorig: 0,
  codciddest: 0,
  codparcorig: 0,
  codparcdest: 0,
  codregorig: 0,
  codregdest: 0,
  obrigatorio: true,
  distancia: 0,
  via: null,
  formula: null,
  unidtempo: 'DI',
  valor: null,
  percentual: 0,
  vlrmin: 0,
  tempo: 1,
  ...r,
});

const escolher = (rotas: RotaFreteErp[], regioes = indiceRegioes([])) =>
  rotasEscolhidas(rotas, origem, destino, regioes);

describe('rotasEscolhidas: a rota mais específica de cada tabela', () => {
  it('parceiro > cidade > região > UF > qualquer destino', () => {
    const regioes = indiceRegioes([{ nucfr: 1, codreg: 7, codcid: SANTA_HELENA }]);
    const uf = rota({ ufdest: GO, vlrmin: 1 });
    const reg = rota({ codregdest: 7, vlrmin: 2 });
    const cid = rota({ codciddest: SANTA_HELENA, vlrmin: 3 });
    const parc = rota({ codparcdest: 121, vlrmin: 4 });
    const geral = rota({ vlrmin: 5 });
    expect(escolher([geral, uf, reg, cid, parc], regioes).get(1)).toEqual([parc]);
    expect(escolher([geral, uf, reg, cid], regioes).get(1)).toEqual([cid]);
    expect(escolher([geral, uf, reg], regioes).get(1)).toEqual([reg]);
    // Ordem do ERP: UFDEST crescente, então a rota sem UF vem antes da de UF.
    expect(escolher([uf, geral], regioes).get(1)).toEqual([geral]);
    expect(escolher([uf], regioes).get(1)).toEqual([uf]);
  });

  it('não serve: outra cidade, outro parceiro, região sem a cidade, outra UF', () => {
    const regioes = indiceRegioes([{ nucfr: 1, codreg: 7, codcid: RIO_VERDE }]);
    expect(
      escolher(
        [
          rota({ codciddest: RIO_VERDE }),
          rota({ codparcdest: 999 }),
          rota({ codregdest: 7 }),
          rota({ ufdest: 9 }),
        ],
        regioes,
      ).size,
    ).toBe(0);
  });

  it('origem só conta preenchida, e tem de ser a cidade da empresa', () => {
    const outraOrigem = rota({ codciddest: SANTA_HELENA, codcidorig: 1427, vlrmin: 9 });
    const daEmpresa = rota({ codciddest: SANTA_HELENA, codcidorig: GOIANIA, vlrmin: 17 });
    const semOrigem = rota({ codciddest: SANTA_HELENA, vlrmin: 30 });
    expect(escolher([outraOrigem]).size).toBe(0);
    expect(escolher([semOrigem, outraOrigem, daEmpresa]).get(1)).toEqual([daEmpresa]);
  });

  it('VALOR DESC com vazio primeiro, como o ORDER BY do ERP', () => {
    const zero = rota({ codparcdest: 121, valor: 0 });
    const vazio = rota({ codciddest: SANTA_HELENA, valor: null });
    expect(escolher([zero, vazio]).get(1)).toEqual([vazio]);
  });

  it('uma rota por tabela e evento', () => {
    const r = escolher([
      rota({ nucfr: 1, codciddest: SANTA_HELENA }),
      rota({ nucfr: 1, codciddest: SANTA_HELENA }),
      rota({ nucfr: 2, codciddest: SANTA_HELENA }),
      rota({ nucfr: 2, codevento: 2, codciddest: SANTA_HELENA }),
    ]);
    expect(r.get(1)).toHaveLength(1);
    expect(r.get(2)).toHaveLength(2);
  });
});

describe('valorDaRota', () => {
  it('sem fórmula: percentual da nota, com o mínimo', () => {
    const r = rota({ percentual: 1.8, vlrmin: 17 });
    expect(valorDaRota(r, { vlrnota: 500 })).toEqual({
      valor: 17,
      conta: '1.8% de 500 = 9; abaixo do mínimo 17 → 17',
    });
    expect(valorDaRota(r, { vlrnota: 2000 })).toEqual({
      valor: 36,
      conta: '1.8% de 2000 = 36 (mínimo 17) → 36',
    });
  });

  it('sem fórmula: Valor fixo soma ao percentual', () => {
    expect(valorDaRota(rota({ valor: 10, percentual: 1, vlrmin: 5 }), { vlrnota: 1000 }).valor).toBe(20);
    expect(valorDaRota(rota({ valor: 10 }), { vlrnota: 1000 }).valor).toBe(10);
  });

  it('com fórmula: a fórmula decide (o mínimo não é aplicado por fora)', () => {
    const r = rota({ formula: 'IF(VLRNOTA<=200 , 28.87 , 32)', vlrmin: 50 });
    expect(valorDaRota(r, { vlrnota: 100 }).valor).toBe(28.87);
    expect(valorDaRota(r, { vlrnota: 300 }).valor).toBe(32);
    const pesada = rota({ formula: 'IF(PESO > 100, 99, 10)' });
    expect(valorDaRota(pesada, { vlrnota: 1, peso: 150 }).valor).toBe(99);
  });
});

describe('freteDasTabelas e menorPorTransportadora', () => {
  it('tira tabela sem evento obrigatório, com total 0 ou fórmula não suportada (com aviso)', () => {
    const avisos: any[] = [];
    const t = freteDasTabelas(
      escolher([
        rota({ nucfr: 1, codciddest: SANTA_HELENA, percentual: 2, vlrmin: 23 }),
        rota({ nucfr: 2, codciddest: SANTA_HELENA, percentual: 2, vlrmin: 28.5, obrigatorio: false }),
        rota({ nucfr: 3, codciddest: SANTA_HELENA }),
        rota({ nucfr: 4, codciddest: SANTA_HELENA, formula: 'VLRNOTA/100*PERCENTUAL=FRETE' }),
      ]),
      { vlrnota: 1000 },
      avisos,
    );
    expect(t.map((x) => [x.nucfr, x.valor])).toEqual([[1, 23]]);
    expect(avisos).toEqual([
      { nucfr: 4, formula: 'VLRNOTA/100*PERCENTUAL=FRETE', motivo: 'variável não suportada: FRETE' },
    ]);
  });

  it('soma os eventos da tabela', () => {
    const t = freteDasTabelas(
      escolher([
        rota({ codevento: 1, codciddest: SANTA_HELENA, valor: 10 }),
        rota({ codevento: 2, codciddest: SANTA_HELENA, valor: 5, obrigatorio: false }),
      ]),
      { vlrnota: 0 },
    );
    expect(t[0].valor).toBe(15);
  });

  it('uma opção por transportadora, a tabela mais barata dela, em ordem de valor', () => {
    const tabelas = [
      { nucfr: 1, valor: 30, rotas: [] },
      { nucfr: 2, valor: 20, rotas: [] },
      { nucfr: 3, valor: 25, rotas: [] },
    ];
    expect(
      menorPorTransportadora(tabelas, [
        { nucfr: 1, codparc: 500 },
        { nucfr: 2, codparc: 500 },
        { nucfr: 3, codparc: 600 },
        { nucfr: 9, codparc: 700 },
      ]).map((o) => [o.codparc, o.tabela.nucfr]),
    ).toEqual([
      [500, 2],
      [600, 3],
    ]);
  });
});

describe('trechosDaRota e prazoTexto', () => {
  it('sem fórmula: mínimo até onde o percentual passa dele', () => {
    expect(trechosDaRota(rota({ percentual: 1.8, vlrmin: 17 }))).toEqual([
      { de: 0, ate: 944.44, valor: 17 },
      { de: 944.44, ate: null, valor: null },
    ]);
    expect(trechosDaRota(rota({ valor: 12, vlrmin: 10 }))).toEqual([{ de: 0, ate: null, valor: 12 }]);
  });

  it('prazo pelo Tempo e a Unidade de Tempo', () => {
    expect(prazoTexto(1, 'DI')).toBe('1 dia');
    expect(prazoTexto(72, 'HR')).toBe('72 horas');
    expect(prazoTexto(1.5, 'DI')).toBe('1,5 dias');
    expect(prazoTexto(0, 'DI')).toBeNull();
    expect(prazoTexto(7, null)).toBe('7');
  });
});
