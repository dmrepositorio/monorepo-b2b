import { Prisma } from '@prisma/client';
import { MedidasProdutosService } from './medidas-produtos.service';

const dec = (v: number) => new Prisma.Decimal(v);

describe('MedidasProdutosService', () => {
  function montar() {
    const prisma = {
      erp_produtos: {
        findMany: jest.fn(async () => [
          {
            codprod: 10,
            codgrupoprod: 50,
            pesobruto: dec(1.5),
            pesoliq: null,
            altura: dec(100),
            largura: null,
            espessura: null,
          },
        ]),
      },
      $queryRaw: jest.fn(),
    };
    const erp = {
      medidas: jest.fn(async (ids: number[]) =>
        ids.map((codprod) => ({ codprod, pesobruto: 2, altura: null, largura: null, espessura: null })),
      ),
      nomesDosGrupos: jest.fn(async () => new Map([[50, 'FERRAGENS']])),
    };
    return { svc: new MedidasProdutosService(prisma as any, erp as any), prisma, erp };
  }

  it('lê do espelho e vai ao ERP só pelo que faltou', async () => {
    const { svc, prisma, erp } = montar();
    const r = await svc.medidas([10, 11, 10]);
    expect(prisma.erp_produtos.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { codprod: { in: [10, 11] }, medidas_lidas: true } }),
    );
    expect(erp.medidas).toHaveBeenCalledWith([11]);
    expect(r).toEqual([
      { codprod: 10, codgrupoprod: 50, pesobruto: 1.5, pesoliq: null, altura: 100, largura: null, espessura: null },
      { codprod: 11, pesobruto: 2, altura: null, largura: null, espessura: null },
    ]);
  });

  it('não chama o ERP quando o espelho tem tudo', async () => {
    const { svc, erp } = montar();
    await svc.medidas([10]);
    expect(erp.medidas).not.toHaveBeenCalled();
    expect(await svc.medidas([])).toEqual([]);
  });

  it('lista sem peso com totais e nome do grupo; o grupo é opcional', async () => {
    const { svc, prisma, erp } = montar();
    prisma.$queryRaw
      .mockResolvedValueOnce([{ lidos: 100n, pendentes: 3n, sem_peso: 7n, sem_medidas: 20n }])
      .mockResolvedValueOnce([{ total: 7n }])
      .mockResolvedValueOnce([
        {
          codprod: 5,
          descrprod: 'PARAFUSO',
          referencia: 'P5',
          marca: null,
          codgrupoprod: 50,
          pesobruto: null,
          pesoliq: dec(0.01),
          altura: null,
          largura: null,
          espessura: null,
        },
      ]);
    const r = await svc.semPeso({ busca: 'paraf', pagina: 2, porPagina: 10 });
    expect(r).toEqual(
      expect.objectContaining({ lidos: 100, pendentes: 3, sem_peso: 7, sem_medidas: 20, total: 7, pagina: 2, por_pagina: 10 }),
    );
    expect(r.itens[0]).toEqual(
      expect.objectContaining({ codprod: 5, grupo: 'FERRAGENS', pesobruto: null, pesoliq: 0.01 }),
    );

    erp.nomesDosGrupos.mockRejectedValueOnce(new Error('Gateway fora'));
    prisma.$queryRaw
      .mockResolvedValueOnce([{ lidos: 1n, pendentes: 0n, sem_peso: 1n, sem_medidas: 0n }])
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([
        { codprod: 5, descrprod: null, referencia: null, marca: null, codgrupoprod: 50, pesobruto: null, pesoliq: null, altura: null, largura: null, espessura: null },
      ]);
    const r2 = await svc.semPeso({});
    expect(r2.itens[0].grupo).toBeNull();
  });
});
