import { MetasErpService } from './metas-erp.service';
import type { ConsultaLR, LinhaLR } from '../erp-gateway/load-records.service';

const JUN = { ano: 2025, mes: 6 };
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
      return { linhas: de(c).filter((x) => !v || x.CODVEND === v), temMais: false };
    }),
  };
  const ds = {
    disponivel: true,
    alterar: jest.fn(async (e: string, chave: Record<string, unknown>, campos: Record<string, unknown>) => {
      const l = (dados[e as 'Meta'] as LinhaLR[]).find((x) => x.CODVEND === String(chave.CODVEND));
      if (l) l.PREVREC = String(campos.PREVREC);
    }),
    incluir: jest.fn(async (e: string, campos: Record<string, unknown>) => {
      (dados[e as 'Meta'] as LinhaLR[]).push(linha(Number(campos.CODVEND), String(campos.PREVREC)));
    }),
  };
  const prisma = { meta_log: { create: jest.fn(async () => ({})) } };
  const svc = new MetasErpService(lr as any, prisma as any, ds as any);
  return { svc, lr, ds, prisma, consultas };
}

const SEM_COLUNA = new Error('loadRecords Meta: ORA-00904: "TGFMET"."CODVOL": identificador inválido');

describe('MetasErpService: qual tabela a empresa usa', () => {
  it('SV: TGFMET não abre, lê a TGMMET mesmo com os valores zerados', async () => {
    const { svc } = montar({ MetaAtual: [linha(9, '0'), linha(10, null)], Meta: SEM_COLUNA });
    expect(await svc.ler(JUN)).toEqual([
      { codvend: 9, valor: 0, editavel: true },
      { codvend: 10, valor: 0, editavel: true },
    ]);
  });

  it('só a TGFMET tem valor: usa ela, e guarda a escolha', async () => {
    const { svc, lr } = montar({ MetaAtual: [], Meta: [linha(162, '380000')] });
    expect(await svc.ler(JUN)).toEqual([{ codvend: 162, valor: 380000, editavel: true }]);
    await svc.ler(JUN);
    expect(lr.primeiro).toHaveBeenCalledTimes(2);
  });

  it('falha passageira sobe, sem escolher a outra tabela', async () => {
    const { svc, ds } = montar({ MetaAtual: new Error('Gateway respondeu 502'), Meta: [linha(9, '1')] });
    await expect(svc.gravar(9, JUN, { valor: 5, anterior: 1 }, QUEM)).rejects.toThrow('502');
    expect(ds.alterar).not.toHaveBeenCalled();
  });

  it('soma as linhas do vendedor e marca como não editável', async () => {
    const { svc } = montar({ MetaAtual: [linha(9, '100'), linha(9, '50.5', { CODPROD: '7' })] });
    expect(await svc.ler(JUN)).toEqual([{ codvend: 9, valor: 150.5, editavel: false }]);
  });
});

describe('MetasErpService.gravar', () => {
  it('altera só o PREVREC, com a chave inteira, relê e registra', async () => {
    const { svc, ds, prisma } = montar({ MetaAtual: [linha(9, '0')] });
    expect(await svc.gravar(9, JUN, { valor: 1500.5, anterior: 0 }, QUEM)).toEqual({
      codvend: 9,
      valor: 1500.5,
      editavel: true,
    });
    expect(ds.alterar).toHaveBeenCalledWith(
      'MetaAtual',
      { CODMETA: '1', DTREF: '01/06/2025', CODVEND: '9', CODEMP: '0', CODPROD: '0', CONTROLE: ' ', MARCA: ' ' },
      { PREVREC: 1500.5 },
    );
    expect(prisma.meta_log.create).toHaveBeenCalledWith({
      data: { codvend: 9, mes: '2025-06', user_id: 5, usuario: 'Gestor', antes: 0, depois: 1500.5 },
    });
  });

  it('sem linha no mês: inclui no formato das que já existem', async () => {
    const { svc, ds } = montar({ MetaAtual: [linha(9, '0', { CODEMP: '3' })] });
    await svc.gravar(12, JUN, { valor: 10, anterior: 0 }, QUEM);
    expect(ds.incluir).toHaveBeenCalledWith('MetaAtual', {
      CODMETA: '1',
      CODEMP: 0,
      CODPROD: 0,
      DTREF: '01/06/2025',
      CODVEND: 12,
      ANALITICO: 'S',
      PREVREC: 10,
    });
  });

  it('recusa quando mudou no ERP, quando está dividida e quando o valor é inválido', async () => {
    const { svc, ds } = montar({ MetaAtual: [linha(9, '700'), linha(10, '1'), linha(10, '2')] });
    await expect(svc.gravar(9, JUN, { valor: 5, anterior: 0 }, QUEM)).rejects.toMatchObject({ status: 409 });
    await expect(svc.gravar(10, JUN, { valor: 5, anterior: 3 }, QUEM)).rejects.toThrow('mais de uma linha');
    await expect(svc.gravar(9, JUN, { valor: -1, anterior: 700 }, QUEM)).rejects.toMatchObject({ status: 400 });
    expect(ds.alterar).not.toHaveBeenCalled();
  });

  it('avisa quando o ERP grava outro valor, e registra o que ficou', async () => {
    const { svc, ds, prisma } = montar({ MetaAtual: [linha(9, '0')] });
    ds.alterar.mockImplementationOnce(async () => undefined);
    await expect(svc.gravar(9, JUN, { valor: 5, anterior: 0 }, QUEM)).rejects.toMatchObject({ status: 502 });
    expect(prisma.meta_log.create).toHaveBeenCalledWith({ data: expect.objectContaining({ antes: 0, depois: 0 }) });
  });
});
