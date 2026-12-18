import { BadRequestException, Logger } from '@nestjs/common';
import { PERMISSOES_KEY } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { RotaFreteErp } from './calculo-frete';
import { CarrierController, FreteErpController } from './carrier.controller';
import { FreteService } from './frete.service';

const GO = 4;
const GOIANIA = 1;
const SANTA_HELENA = 258;
const ACREUNA = 4;
const JATAI = 161;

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

function montar(opts: { preferencial?: number | null; cidadeEntrega?: number } = {}) {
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

describe('FreteService.opcoes (GET /carriers/opcoes)', () => {
  it('uma opção por transportadora com rota para a cidade, no formato do app', async () => {
    const { svc, erp } = montar({ preferencial: 510 });
    const r = await svc.opcoes(121, 2000);
    expect(r).toEqual([
      {
        codparc: 500,
        nome: 'AGUIA TRANSPORTES LTDA',
        descricao: 'Prazo: 1 dia',
        tipo: null,
        vlrfrete: 36,
        cif_fob: 'F',
        minimo_cif: 0,
        padrao: false,
        nucfr: 4,
        prazo: '1 dia',
        calculo: 'tabela 4, cidade 1 → cidade 258: 1.8% de 2000 = 36 (mínimo 17) → 36',
      },
      expect.objectContaining({ codparc: 510, vlrfrete: 40, padrao: true, nucfr: 51 }),
    ]);
    // Origem: empresa padrão; destino: cliente 121 na cidade 258.
    expect(erp.rotasPara).toHaveBeenCalledWith(
      { codparc: 0, codcid: GOIANIA, coduf: GO },
      { codparc: 121, codcid: SANTA_HELENA, coduf: GO },
    );
  });

  it('o mínimo vale para nota pequena', async () => {
    const { svc } = montar();
    const r = await svc.opcoes(121, 100);
    expect(r.map((o) => [o.codparc, o.vlrfrete])).toEqual([
      [500, 17],
      [510, 23],
    ]);
  });

  it('cidade escolhida: fórmula do ERP e rota com fórmula não suportada fica de fora com aviso', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { svc, erp } = montar();
    const r = await svc.opcoes(121, 5000, ACREUNA);
    expect(r.map((o) => [o.codparc, o.vlrfrete])).toEqual([[500, 70]]);
    expect(erp.rotasPara.mock.calls[0][1]).toEqual({ codparc: 121, codcid: ACREUNA, coduf: GO });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('tabela 8 ignorada'));
    warn.mockRestore();
  });

  it('IF por valor da nota', async () => {
    const { svc } = montar();
    expect((await svc.opcoes(121, 150, JATAI))[0].vlrfrete).toBe(28.87);
    expect((await svc.opcoes(121, 250, JATAI))[0].vlrfrete).toBe(32);
  });

  it('usa a cidade de entrega do complemento do parceiro, como o ERP', async () => {
    const { svc, erp } = montar({ cidadeEntrega: JATAI });
    await svc.opcoes(121, 100);
    expect(erp.rotasPara.mock.calls[0][1]).toEqual({ codparc: 121, codcid: JATAI, coduf: GO });
  });

  it('recusa cidade de outra UF e cliente sem cidade não tem opção', async () => {
    const { svc, entrega } = montar();
    await expect(svc.opcoes(121, 100, 9999)).rejects.toBeInstanceOf(BadRequestException);
    entrega.ufDoParceiro.mockResolvedValueOnce(null as any);
    expect(await svc.opcoes(121, 100)).toEqual([]);
  });

  it('as opções exigem a permissão de criar pedido', () => {
    expect(Reflect.getMetadata(PERMISSOES_KEY, CarrierController)).toEqual([PERMISSOES.PEDIDOS_CRIAR]);
  });
});

describe('FreteService.faixasOffline (GET /sync/frete)', () => {
  it('mantém o formato e leva só os trechos de valor fixo', async () => {
    const { svc } = montar();
    expect(await svc.faixasOffline()).toEqual({
      minimo_nota: 0,
      itens: [
        // Acreuna: tabela 4 (fórmula da Social) → mínimo até 1428,57; a 8 tem fórmula não suportada.
        { codcid: ACREUNA, valor_de: 0, valor_ate: 1428.57, frete: 20 },
        // Jataí: IF(VLRNOTA<=200, 28.87, 32) vira duas faixas.
        { codcid: JATAI, valor_de: 0, valor_ate: 200, frete: 28.87 },
        { codcid: JATAI, valor_de: 200, valor_ate: null, frete: 32 },
        // Santa Helena: a tabela de menor mínimo (4: 17 até 944,44).
        { codcid: SANTA_HELENA, valor_de: 0, valor_ate: 944.44, frete: 17 },
      ],
    });
  });

  it('sem empresa de origem: vazio', async () => {
    const { svc, erp } = montar();
    erp.origemEmpresa.mockResolvedValueOnce(null as any);
    expect(await svc.faixasOffline()).toEqual({ minimo_nota: 0, itens: [] });
  });
});

describe('FreteService.tabelasErp (GET /carriers/tabelas-erp)', () => {
  it('lista tabelas, transportadoras e rotas do ERP', async () => {
    const { svc } = montar();
    const r = await svc.tabelasErp();
    const t4 = r.tabelas.find((t) => t.nucfr === 4)!;
    expect(t4.transportadoras).toEqual([{ codparc: 500, nome: 'AGUIA TRANSPORTES LTDA ', ativo: true }]);
    expect(t4.rotas[0]).toEqual(
      expect.objectContaining({
        codciddest: SANTA_HELENA,
        cidade_destino: 'CID 258',
        percentual: 1.8,
        vlrmin: 17,
        prazo: '1 dia',
        obrigatorio: true,
      }),
    );
  });

  it('é só leitura e exige a permissão de configurações do painel', () => {
    expect(Reflect.getMetadata(PERMISSOES_KEY, FreteErpController)).toEqual([
      PERMISSOES.ADMIN_CONFIG_GERENCIAR,
    ]);
    const metodos = Object.getOwnPropertyNames(FreteErpController.prototype).filter((m) => m !== 'constructor');
    expect(metodos).toEqual(['listar']);
  });
});
