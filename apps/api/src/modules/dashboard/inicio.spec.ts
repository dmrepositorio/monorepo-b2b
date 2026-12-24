import type { ConsultaLR, LinhaLR } from '../erp-gateway/load-records.service';
import { PERMISSOES } from '../admin/permissions.catalog';
import { InicioController } from './inicio.controller';
import { InicioService, periodoAnterior, periodoValido } from './inicio.service';

const DEZ = { de: '2026-12-01', ate: '2026-12-24' };
let seq = 0;
const nota = (tip: string, valor: number, extra: LinhaLR = {}): LinhaLR => ({
  NUNOTA: String(++seq + 1000),
  TIPMOV: tip,
  STATUSNOTA: 'L',
  VLRNOTA: String(valor),
  CODVEND: '9',
  TipoOperacao_ATUALFIN: tip === 'D' ? '-1' : '1',
  ...extra,
});

function montar(porInicio: Record<string, LinhaLR[]> = {}, disponivel = true) {
  const lr = {
    disponivel,
    faixa: jest.fn(async (c: ConsultaLR) => ({
      linhas: porInicio[String(c.parametros?.[0].valor)] ?? [],
      temMais: false,
    })),
  };
  const prisma = {
    users: {
      groupBy: jest.fn(async () => [
        { role: 'admin', released: true, _count: { _all: 1 } },
        { role: 'vendedor', released: false, _count: { _all: 2 } },
        { role: 'empresa', released: true, _count: { _all: 4 } },
      ]),
    },
    erp_vendedores: {
      findMany: jest.fn(async () => [
        { codvend: 9, nome: 'ANA', ativo: true, removido_no_erp: false, erro_leitura: null },
        { codvend: 10, nome: 'BRUNO', ativo: false, removido_no_erp: false, erro_leitura: null },
        { codvend: 11, nome: 'CARLA', ativo: false, removido_no_erp: false, erro_leitura: 'x' },
      ]),
    },
    user_integrations: {
      findMany: jest.fn(async () => [{ seller_code: 9 }, { seller_code: 10 }, { seller_code: 11 }]),
    },
    erp_produtos: { count: jest.fn(async () => 7) },
    settings: {
      findMany: jest.fn(async () => [
        { chave: 'gw_estoque_ultima', valor: '{"erro":"caiu"}' },
        { chave: 'gw_produtos_ultima', valor: '{"erro":null}' },
        { chave: 'gw_vendedores_ultima', valor: 'quebrado' },
      ]),
    },
    order_submissions: { findMany: jest.fn(async () => [{ nunota: 77 }]) },
  };
  return { svc: new InicioService(prisma as any, lr as any), lr, prisma };
}

describe('períodos', () => {
  it.each([
    ['2026-12-01', '2026-12-24', '2026-11-01', '2026-11-24'],
    ['2026-11-01', '2026-11-30', '2026-10-01', '2026-10-31'],
    ['2026-03-01', '2026-03-30', '2026-02-01', '2026-02-28'],
    ['2026-01-01', '2026-12-24', '2025-01-01', '2025-12-24'],
    ['2026-12-18', '2026-12-24', '2026-12-11', '2026-12-17'],
    ['2026-12-24', '2026-12-24', '2026-12-23', '2026-12-23'],
  ])('%s a %s compara com %s a %s', (de, ate, ade, aate) => {
    expect(periodoAnterior({ de, ate })).toEqual({ de: ade, ate: aate });
  });

  it('recusa data inválida, invertida e mais de 3 meses', () => {
    expect(periodoValido('2026-10-01', '2026-12-31')).toEqual({ de: '2026-10-01', ate: '2026-12-31' });
    for (const [de, ate] of [
      [undefined, '2026-12-01'],
      ['2026-02-30', '2026-03-01'],
      ['2026-12-02', '2026-12-01'],
      ['2026-09-30', '2026-12-31'],
    ]) {
      expect(() => periodoValido(de, ate)).toThrow();
    }
  });
});

describe('InicioService.vendas', () => {
  it('conta só o que gera financeiro; devolução desconta; B2B separado', async () => {
    const { svc, lr } = montar({
      '01/12/2026': [
        nota('V', 1000),
        nota('V', 500.5, { CODVEND: '10' }),
        nota('V', 750000, { TipoOperacao_ATUALFIN: '0' }), // demonstração
        nota('V', 100, { CODVEND: null }),
        nota('D', 200),
        nota('P', 300),
        nota('P', 40, { STATUSNOTA: 'A' }),
        nota('P', 9999, { TipoOperacao_ATUALFIN: '0' }), // orçamento
        nota('P', 50, { NUNOTA: '77', TipoOperacao_ATUALFIN: '0', STATUSNOTA: 'A' }),
      ],
      '01/11/2026': [nota('V', 800)],
    });
    const r = await svc.vendas(DEZ);
    expect(r.anterior).toEqual({ de: '2026-11-01', ate: '2026-11-24' });
    expect(r.atual).toEqual({
      vendas: { valor: 1400.5, notas: 3, devolucoes: 200, ticket: 533.5 },
      pedidos: {
        b2b: { quantidade: 1, valor: 50, a_confirmar: 1 },
        todos: { quantidade: 3, valor: 390, a_confirmar: 2 },
      },
    });
    expect(r.antes.vendas.valor).toBe(800);
    expect(r.ranking_vendedores).toEqual([
      { codigo: 9, nome: 'ANA', valor: 800, quantidade: 1 },
      { codigo: 10, nome: 'BRUNO', valor: 500.5, quantidade: 1 },
      { codigo: 0, nome: 'Sem vendedor na nota', valor: 100, quantidade: 1 },
    ]);
    // O último dia entra inteiro.
    expect(lr.faixa.mock.calls[0][0].parametros?.map((p) => p.valor)).toEqual(['01/12/2026', '25/12/2026']);
  });

  it('guarda por 5 minutos; erro e total parcial não ficam guardados', async () => {
    const { svc, lr } = montar();
    await svc.vendas(DEZ);
    await svc.vendas(DEZ);
    expect(lr.faixa).toHaveBeenCalledTimes(2);
    svc.agora = () => Date.now() + 5 * 60_000 + 1;
    lr.faixa.mockResolvedValueOnce({ linhas: [], temMais: true });
    await expect(svc.vendas(DEZ)).rejects.toThrow('período menor');
    await expect(svc.vendas(DEZ)).resolves.toBeTruthy();
  });

  it('sem Gateway: 400, sem consultar', async () => {
    const { svc, lr } = montar({}, false);
    await expect(svc.vendas(DEZ)).rejects.toMatchObject({ status: 400 });
    await expect(svc.produtos(DEZ)).rejects.toMatchObject({ status: 400 });
    expect(lr.faixa).not.toHaveBeenCalled();
  });
});

it('produtos: líquido de desconto e devolução, serviços à parte, 10 no máximo', async () => {
  const item = (cod: number, qtd: number, valor: number, extra: LinhaLR = {}): LinhaLR => ({
    CODPROD: String(cod),
    QTDNEG: String(qtd),
    VLRTOT: String(valor),
    VLRDESC: null,
    USOPROD: 'R',
    Produto_DESCRPROD: `P${cod}`,
    CabecalhoNota_TIPMOV: 'V',
    ...extra,
  });
  const { svc, lr } = montar({
    '01/12/2026': [
      item(1, 2, 100, { VLRDESC: '10' }),
      item(1, 1, 45, { CabecalhoNota_TIPMOV: 'D' }),
      item(2, 1, 30, { CabecalhoNota_TIPMOV: 'D' }),
      item(3, 1, 500, { USOPROD: 'S' }),
      ...Array.from({ length: 12 }, (_, i) => item(100 + i, 1, 1000 + i)),
    ],
  });
  const r = await svc.produtos(DEZ);
  expect(r.produtos).toHaveLength(10);
  expect(r.produtos[0]).toMatchObject({ codigo: 111, valor: 1011 });
  expect(r.servicos).toEqual([{ codigo: 3, nome: 'P3', valor: 500, quantidade: 1 }]);
  expect(lr.faixa.mock.calls[0][0].expressao).toContain('ATUALFIN <> 0');
  lr.faixa.mockResolvedValueOnce({ linhas: [item(1, 2, 100, { VLRDESC: '10' }), item(1, 1, 45, { CabecalhoNota_TIPMOV: 'D' })], temMais: false });
  expect((await svc.produtos({ de: '2026-10-01', ate: '2026-10-02' })).produtos).toEqual([
    { codigo: 1, nome: 'P1', valor: 45, quantidade: 1 },
  ]);
});

it('geral: contas e avisos; leitura com erro não vira acesso indevido', async () => {
  const { svc } = montar();
  expect(await svc.geral()).toEqual({
    usuarios: { total: 7, ativos: 5, empresas: 4 },
    vendedores: { ativos: 1, total: 3, com_acesso: 1 },
    avisos: [
      { tipo: 'acesso_indevido', quantidade: 1, detalhe: 'BRUNO' },
      { tipo: 'sincronizacao', quantidade: 1, detalhe: 'estoque' },
      { tipo: 'sem_peso', quantidade: 7, detalhe: null },
    ],
  });
});

it('exige a permissão de indicadores, não a do painel do vendedor', () => {
  const metas = Reflect.getMetadataKeys(InicioController).map((k) => Reflect.getMetadata(k, InicioController));
  expect(JSON.stringify(metas)).toContain(PERMISSOES.ADMIN_INDICADORES_VER);
});
