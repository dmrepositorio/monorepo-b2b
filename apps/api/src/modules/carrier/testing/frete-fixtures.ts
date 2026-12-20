import { RotaFreteErp } from '../calculo-frete';
import { FreteService } from '../frete.service';

/** Recorte das rotas e do cadastro de frete do sandbox, para os testes. */
export const GO = 4;
export const GOIANIA = 1;
export const SANTA_HELENA = 258;
export const ACREUNA = 4;
export const JATAI = 161;

const rota = (r: Partial<RotaFreteErp>): RotaFreteErp => ({
  nucfr: 1,
  codevento: 1,
  descrevento: 'Frete',
  uforig: 0,
  ufdest: 0,
  codcidorig: GOIANIA,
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

// Recorte das rotas reais do sandbox (origem Goiânia).
const ROTAS = [
  rota({ nucfr: 4, codciddest: SANTA_HELENA, percentual: 1.8, vlrmin: 17 }),
  rota({ nucfr: 51, codciddest: SANTA_HELENA, percentual: 2, vlrmin: 23 }),
  rota({ nucfr: 216, codciddest: SANTA_HELENA, percentual: 2, vlrmin: 28.5, obrigatorio: false }),
  rota({ nucfr: 119, codciddest: SANTA_HELENA, percentual: 2, vlrmin: 50, tempo: 72, unidtempo: 'HR' }),
  rota({
    nucfr: 4,
    codciddest: ACREUNA,
    percentual: 1.4,
    vlrmin: 20,
    formula: 'IF(VLRNOTA * (PERCENTUAL/100) < VLRMIN , VLRMIN , VLRNOTA * (PERCENTUAL/100))',
  }),
  rota({ nucfr: 8, codciddest: ACREUNA, percentual: 1.5, vlrmin: 23, formula: 'VLRNOTA/100*PERCENTUAL=FRETE<FRTMIN' }),
  rota({ nucfr: 51, codciddest: JATAI, formula: 'IF(VLRNOTA<=200 , 28.87 , 32)' }),
  // Origem de outra cidade: não serve para a empresa em Goiânia.
  rota({ nucfr: 51, codciddest: SANTA_HELENA, codcidorig: 1427, percentual: 1, vlrmin: 1 }),
];

const CADASTRO = {
  tabelas: [
    { nucfr: 4, descricao: 'AGUIA TRANSPORTES', observacao: null, criterio_rateio: null, servico_correios: null },
    { nucfr: 8, descricao: 'RODAN TRANSPORTE', observacao: null, criterio_rateio: null, servico_correios: null },
    { nucfr: 51, descricao: 'CEARENSE', observacao: null, criterio_rateio: null, servico_correios: null },
    { nucfr: 119, descricao: 'MPJ', observacao: null, criterio_rateio: null, servico_correios: null },
    { nucfr: 216, descricao: 'OUTRA', observacao: null, criterio_rateio: null, servico_correios: null },
  ],
  transportadoras: [
    { nucfr: 4, codparc: 500, nome: 'AGUIA TRANSPORTES LTDA ', ativo: true },
    { nucfr: 8, codparc: 800, nome: 'RODAN', ativo: true },
    { nucfr: 51, codparc: 510, nome: 'CEARENSE', ativo: true },
    { nucfr: 216, codparc: 216, nome: 'OUTRA', ativo: true },
    // Transportadora inativa no ERP não aparece.
    { nucfr: 119, codparc: 119, nome: 'MPJ', ativo: false },
  ],
  regioes: [],
  cidadesRegiao: [],
};

export function montar(opts: { preferencial?: number | null; cidadeEntrega?: number } = {}) {
  const entrega = {
    ufDoParceiro: jest.fn(async () => ({ codcid: SANTA_HELENA, coduf: GO, uf: 'GO' })),
    cidadesDaUf: jest.fn(async () => [
      { codcid: SANTA_HELENA, nome: 'SANTA HELENA' },
      { codcid: ACREUNA, nome: 'ACREUNA' },
      { codcid: JATAI, nome: 'JATAI' },
    ]),
  };
  const erp = {
    cadastro: jest.fn(async () => CADASTRO),
    rotas: jest.fn(async () => ROTAS),
    rotasPara: jest.fn(async (_o: unknown, _d: unknown) => ROTAS),
    origemEmpresa: jest.fn(async () => ({ codparc: 0, codcid: GOIANIA, coduf: GO })),
    empresaOrigem: jest.fn(async (codemp: number) => ({ codemp, nome: 'EMPRESA TESTE', cep: '74453400' })),
    destinoParceiro: jest.fn(async (codparc: number) => ({
      codparc,
      codcid: opts.cidadeEntrega ?? SANTA_HELENA,
      coduf: GO,
      codparctransp: opts.preferencial ?? null,
    })),
    ufsDasCidades: jest.fn(async (c: number[]) => new Map(c.map((x) => [x, { uf: GO, nome: `CID ${x}` }]))),
  };
  const svc = new FreteService(entrega as any, erp as any);
  return { svc, entrega, erp };
}

