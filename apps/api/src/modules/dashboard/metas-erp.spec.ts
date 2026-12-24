import { dividir100, MetasErpService } from './metas-erp.service';
import type { ConsultaLR, LinhaLR } from '../erp-gateway/load-records.service';

const JUN = { ano: 2025, mes: 6 };
const EM_JUNHO = new Date('2025-06-10T12:00:00-03:00').getTime();
const QUEM = { id: 5, nome: 'Gestor' };
const linha = (codvend: number, prevrec: string | null, extra: LinhaLR = {}): LinhaLR => ({
  CODMETA: '1',
  DTREF: '01/06/2025 00:00:00',
  CODVEND: String(codvend),
  PREVREC: prevrec,
  CODEMP: '0',
  CODPROD: '0',
  CONTROLE: null,
  MARCA: null,
  ...extra,
});

/** ERP de mentira: guarda as linhas por entidade e aplica o que foi gravado. */
function montar(dados: { MetaAtual?: LinhaLR[] | Error; Meta?: LinhaLR[] | Error }) {
  const consultas: ConsultaLR[] = [];
  const de = (c: ConsultaLR): LinhaLR[] => {
    consultas.push(c);
    const d = dados[c.entidade as 'Meta'] ?? [];
    if (d instanceof Error) throw d;
    return d;
  };
  const lr = {
    primeiro: jest.fn(async (c: ConsultaLR) => {
      const l = de(c);
      return (c.expressao.includes('PREVREC > 0') ? l.find((x) => Number(x.PREVREC) > 0) : l[0]) ?? null;
    }),
    pagina: jest.fn(async (c: ConsultaLR) => {
      const v = c.expressao.includes('CODVEND = ?') ? String(c.parametros?.[0].valor) : null;
      return { linhas: de(c).filter((x) => !v || x.CODVEND === v).map((x) => ({ ...x })), temMais: false };
    }),
  };
  type Reg = { chave: Record<string, unknown>; campos: Record<string, unknown>; incluir?: boolean };
  const ds = {
    disponivel: true,
    gravarVarios: jest.fn(async (e: string, _chaves: string[], regs: Reg[]) => {
      const tabela = dados[e as 'Meta'] as LinhaLR[];
      for (const r of regs) {
        const novos = Object.fromEntries(Object.entries(r.campos).map(([k, v]) => [k, String(v)]));
        if (r.incluir) {
          tabela.push(linha(Number(r.chave.CODVEND), '0', { DTREF: `${r.chave.DTREF} 00:00:00`, ...novos }));
        } else {
          const l = tabela.find(
            (x) => x.CODVEND === String(r.chave.CODVEND) && x.DTREF?.startsWith(String(r.chave.DTREF)),
          );
          Object.assign(l as LinhaLR, novos);
        }
      }
    }),
  };
  const prisma = { meta_log: { createMany: jest.fn(async () => ({})) } };
  const svc = new MetasErpService(lr as any, prisma as any, ds as any);
  svc.agora = () => EM_JUNHO;
  return { svc, lr, ds, prisma, consultas };
}

const SEM_COLUNA = new Error('loadRecords Meta: ORA-00904: "TGFMET"."CODVOL": identificador inválido');

const JUL = { DTREF: '01/07/2025 00:00:00' };
const mes = (r: Awaited<ReturnType<MetasErpService['doAno']>>, cod: number, m: number) =>
  r.vendedores.find((v) => v.codvend === cod)?.meses[m - 1];

describe('MetasErpService: qual tabela a empresa usa', () => {
  it('SV: TGFMET não abre, lê a TGMMET mesmo com os valores zerados', async () => {
    const { svc, consultas } = montar({
      MetaAtual: [linha(9, '0', { PERCENTUAL: '3.57' }), linha(10, null)],
      Meta: SEM_COLUNA,
    });
    const r = await svc.doAno(2025);
    expect(r).toMatchObject({ ano: 2025, primeiro_mes_editavel: 6 });
    expect(r.vendedores.map((v) => [v.codvend, v.meses.length])).toEqual([[9, 12], [10, 12]]);
    expect(mes(r, 9, 6)).toEqual({ valor: 0, percentual: 3.57, editavel: true });
    expect(consultas.slice(-1)[0].parametros?.map((p) => p.valor)).toEqual(['01/01/2025', '01/01/2026']);
  });

  it('só a TGFMET tem valor: usa ela, sem pedir PERCENTUAL, e guarda a escolha', async () => {
    const { svc, lr, consultas } = montar({ MetaAtual: [], Meta: [linha(162, '380000')] });
    expect(await svc.doVendedor(162, JUN)).toBe(380000);
    await svc.doVendedor(162, JUN);
    expect(lr.primeiro).toHaveBeenCalledTimes(2);
    expect(consultas.slice(-1)[0]).toMatchObject({ entidade: 'Meta', campos: 'CODMETA,DTREF,CODVEND,PREVREC' });
  });

  it('falha passageira sobe, sem escolher a outra tabela', async () => {
    const { svc, ds } = montar({ MetaAtual: new Error('Gateway respondeu 502'), Meta: [linha(9, '1')] });
    await expect(
      svc.gravarAno(2025, [{ codvend: 9, mes: 6, valor: 5, anterior: 1 }], QUEM),
    ).rejects.toThrow('502');
    expect(ds.gravarVarios).not.toHaveBeenCalled();
  });

  it('soma as linhas do vendedor e marca como não editável', async () => {
    const { svc } = montar({ MetaAtual: [linha(9, '100'), linha(9, '50.5', { CODPROD: '7' })] });
    expect(mes(await svc.doAno(2025), 9, 6)).toEqual({ valor: 150.5, percentual: 0, editavel: false });
  });

  it('meses editáveis: ano passado nenhum, ano seguinte todos', async () => {
    const { svc } = montar({ MetaAtual: [linha(9, '0')] });
    expect((await svc.doAno(2024)).primeiro_mes_editavel).toBe(13);
    expect((await svc.doAno(2026)).primeiro_mes_editavel).toBe(1);
  });

  it('lista cortada nunca vira total parcial', async () => {
    const { svc, lr } = montar({ MetaAtual: [linha(9, '1')] });
    lr.pagina.mockResolvedValue({ linhas: [linha(9, '1')], temMais: true });
    await expect(svc.doAno(2025)).rejects.toMatchObject({ status: 502 });
  });
});

describe('MetasErpService.gravarAno', () => {
  it('grava o valor e refaz o percentual de todos do mês, com a chave inteira', async () => {
    const { svc, ds, prisma } = montar({
      MetaAtual: [
        linha(9, '0', { PERCENTUAL: '3.57' }),
        linha(10, '100', { PERCENTUAL: '100' }),
        linha(11, '0', { PERCENTUAL: '0' }),
        linha(10, '50', { ...JUL, PERCENTUAL: '7' }),
      ],
    });
    const r = await svc.gravarAno(2025, [{ codvend: 9, mes: 6, valor: 300, anterior: 0 }], QUEM);
    expect(mes(r, 9, 6)).toEqual({ valor: 300, percentual: 75, editavel: true });
    expect(mes(r, 10, 6)).toEqual({ valor: 100, percentual: 25, editavel: true });
    expect(mes(r, 10, 7)?.percentual).toBe(7);
    const chave = { CODMETA: '1', DTREF: '01/06/2025', CODEMP: '0', CODPROD: '0', CONTROLE: ' ', MARCA: ' ' };
    expect(ds.gravarVarios).toHaveBeenCalledTimes(1);
    expect(ds.gravarVarios).toHaveBeenCalledWith(
      'MetaAtual',
      ['CODMETA', 'DTREF', 'CODVEND', 'CODEMP', 'CODPROD', 'CONTROLE', 'MARCA'],
      [
        { chave: { ...chave, CODVEND: '9' }, campos: { PREVREC: 300, PERCENTUAL: 75 } },
        { chave: { ...chave, CODVEND: '10' }, campos: { PERCENTUAL: 25 } },
      ],
    );
    expect(prisma.meta_log.createMany).toHaveBeenCalledWith({
      data: [{ codvend: 9, mes: '2025-06', user_id: 5, usuario: 'Gestor', antes: 0, depois: 300 }],
    });
  });

  it('vários meses: uma chamada por mês; mês zerado mantém os percentuais', async () => {
    const { svc, ds } = montar({
      MetaAtual: [linha(9, '10', { PERCENTUAL: '100' }), linha(9, '0', JUL)],
    });
    const r = await svc.gravarAno(
      2025,
      [
        { codvend: 9, mes: 7, valor: 20, anterior: 0 },
        { codvend: 9, mes: 6, valor: 0, anterior: 10 },
      ],
      QUEM,
    );
    expect(ds.gravarVarios).toHaveBeenCalledTimes(2);
    expect(mes(r, 9, 6)).toMatchObject({ valor: 0, percentual: 100 });
    expect(mes(r, 9, 7)).toMatchObject({ valor: 20, percentual: 100 });
  });

  it('sem linha no mês: inclui no formato das que já existem', async () => {
    const { svc, ds } = montar({ MetaAtual: [linha(9, '0', { CODEMP: '3' })] });
    await svc.gravarAno(2025, [{ codvend: 12, mes: 8, valor: 10, anterior: 0 }], QUEM);
    expect(ds.gravarVarios.mock.calls[0][2]).toEqual([
      {
        chave: { CODMETA: '1', CODEMP: 0, CODPROD: 0, DTREF: '01/08/2025', CODVEND: 12 },
        campos: { PREVREC: 10, PERCENTUAL: 100, ANALITICO: 'S' },
        incluir: true,
      },
    ]);
  });

  it('TGFMET não tem percentual: grava só o valor', async () => {
    const { svc, ds } = montar({ MetaAtual: [], Meta: [linha(9, '1'), linha(10, '1')] });
    await svc.gravarAno(2025, [{ codvend: 9, mes: 6, valor: 5, anterior: 1 }], QUEM);
    expect(ds.gravarVarios.mock.calls[0][2]).toEqual([expect.objectContaining({ campos: { PREVREC: 5 } })]);
  });

  it('recusa mês passado, valor inválido, repetida, dividida e o que mudou no ERP', async () => {
    const { svc, ds } = montar({ MetaAtual: [linha(9, '700'), linha(10, '1'), linha(10, '2')] });
    const g = (...m: [number, number, number, number][]) =>
      svc.gravarAno(2025, m.map(([codvend, mes, valor, anterior]) => ({ codvend, mes, valor, anterior })), QUEM);
    await expect(g([9, 5, 1, 0])).rejects.toThrow('meses anteriores');
    await expect(g([9, 6, -1, 700])).rejects.toMatchObject({ status: 400 });
    await expect(g([9, 6, 1, 700], [9, 6, 2, 700])).rejects.toThrow('repetida');
    await expect(g([10, 6, 5, 3])).rejects.toThrow('mais de uma linha');
    await expect(g([9, 6, 5, 0], [9, 7, 5, 0])).rejects.toMatchObject({ status: 409 });
    await expect(svc.gravarAno(2024, [{ codvend: 9, mes: 12, valor: 1, anterior: 0 }], QUEM)).rejects.toThrow(
      'meses anteriores',
    );
    expect(ds.gravarVarios).not.toHaveBeenCalled();
  });

  it('nada mudou: não chama o ERP', async () => {
    const { svc, ds } = montar({ MetaAtual: [linha(9, '7')] });
    await svc.gravarAno(2025, [{ codvend: 9, mes: 6, valor: 7, anterior: 7 }], QUEM);
    expect(ds.gravarVarios).not.toHaveBeenCalled();
  });

  it('falha no meio: avisa que foi parte e registra só o que ficou', async () => {
    const { svc, ds, prisma } = montar({ MetaAtual: [linha(9, '0'), linha(9, '0', JUL)] });
    const original = ds.gravarVarios.getMockImplementation()!;
    ds.gravarVarios.mockImplementationOnce(original).mockRejectedValueOnce(new Error('caiu'));
    await expect(
      svc.gravarAno(
        2025,
        [
          { codvend: 9, mes: 6, valor: 5, anterior: 0 },
          { codvend: 9, mes: 7, valor: 5, anterior: 0 },
        ],
        QUEM,
      ),
    ).rejects.toThrow('só parte das metas (1 de 2)');
    expect(prisma.meta_log.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ mes: '2025-06', antes: 0, depois: 5 })],
    });
  });

  it('ERP responde ok mas não grava: 502 e nada registrado', async () => {
    const { svc, ds, prisma } = montar({ MetaAtual: [linha(9, '0')] });
    ds.gravarVarios.mockImplementationOnce(async () => undefined);
    await expect(
      svc.gravarAno(2025, [{ codvend: 9, mes: 6, valor: 5, anterior: 0 }], QUEM),
    ).rejects.toMatchObject({ status: 502 });
    expect(prisma.meta_log.createMany).not.toHaveBeenCalled();
  });
});

describe('dividir100', () => {
  it.each([
    [[1, 1, 1], [33.34, 33.33, 33.33]],
    [[1_000_000, 1], [99.99, 0.01]],
    [[5, 0], [100, 0]],
  ])('%j soma 100 e não zera quem tem meta', (valores, esperado) => {
    expect(dividir100(valores, valores.reduce((a, b) => a + b, 0))).toEqual(esperado);
  });
});
