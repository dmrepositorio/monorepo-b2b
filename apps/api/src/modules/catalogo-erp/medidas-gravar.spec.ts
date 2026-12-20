import { BadGatewayException, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { MedidasProdutosService } from './medidas-produtos.service';

describe('MedidasProdutosService.gravar (peso e medidas no Sankhya)', () => {
  const quem = { id: 7, nome: 'Alfredo' };

  function montar(erpInicial: Record<string, number | null> | null, erpDepois?: Record<string, number | null>) {
    let leituras = 0;
    const base = { codprod: 5926, codgrupoprod: 10, pesobruto: null, pesoliq: null, altura: null, largura: null, espessura: null };
    const erp = {
      medidas: jest.fn(async () => {
        leituras++;
        if (!erpInicial) return [];
        return [{ ...base, ...(leituras === 1 ? erpInicial : (erpDepois ?? erpInicial)) }];
      }),
    };
    const ds = { disponivel: true, alterar: jest.fn(async () => ({})) };
    const prisma = {
      produto_medidas_log: { create: jest.fn(async () => ({})) },
      erp_produtos: { updateMany: jest.fn(async () => ({ count: 1 })) },
    };
    const svc = new MedidasProdutosService(prisma as any, erp as any, ds as any);
    return { svc, erp, ds, prisma };
  }

  it('grava só o que mudou, relê do ERP, atualiza o espelho e registra quem mudou', async () => {
    const { svc, ds, prisma } = montar({ pesobruto: null, altura: 100 }, { pesobruto: 0.25, altura: 100 });
    const r = await svc.gravar(
      5926,
      { valores: { pesobruto: 0.25, altura: 100 }, anteriores: { pesobruto: null, altura: 100 } },
      quem,
    );
    expect(ds.alterar).toHaveBeenCalledWith('Produto', { CODPROD: 5926 }, { PESOBRUTO: '0.25' });
    expect(prisma.erp_produtos.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { codprod: 5926 }, data: expect.objectContaining({ pesobruto: 0.25, medidas_lidas: true }) }),
    );
    expect(prisma.produto_medidas_log.create).toHaveBeenCalledWith({
      data: { codprod: 5926, user_id: 7, usuario: 'Alfredo', antes: { pesobruto: null }, depois: { pesobruto: 0.25 } },
    });
    expect(r).toMatchObject({ alterado: true, produto: { pesobruto: 0.25 } });
  });

  it('recusa com 409 e não grava quando o produto mudou no Sankhya depois que a tela abriu', async () => {
    const { svc, ds, prisma } = montar({ pesobruto: 1.2 });
    const e = await svc
      .gravar(5926, { valores: { pesobruto: 0.5 }, anteriores: { pesobruto: null } }, quem)
      .catch((x) => x);
    expect(e).toBeInstanceOf(ConflictException);
    expect(e.getResponse()).toMatchObject({ atual: { pesobruto: 1.2 } });
    expect(e.message).toContain('Peso bruto 1,2');
    expect(ds.alterar).not.toHaveBeenCalled();
    // O espelho velho é corrigido para a tela mostrar o valor do ERP.
    expect(prisma.erp_produtos.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ pesobruto: 1.2 }) }),
    );
  });

  it('valida os valores antes de ir ao ERP', async () => {
    const { svc, erp, ds } = montar({});
    for (const valores of [{}, { pesobruto: 0 }, { pesobruto: -1 }, { altura: 200_000 }]) {
      await expect(svc.gravar(5926, { valores, anteriores: { pesobruto: null, altura: null } }, quem)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    // Sem o valor que a tela mostrava não dá para saber se o ERP mudou.
    await expect(svc.gravar(5926, { valores: { pesobruto: 1 }, anteriores: {} }, quem)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(erp.medidas).not.toHaveBeenCalled();
    expect(ds.alterar).not.toHaveBeenCalled();
  });

  it('peso líquido maior que o bruto é recusado', async () => {
    const { svc, ds } = montar({ pesobruto: 1 });
    await expect(
      svc.gravar(5926, { valores: { pesoliq: 2 }, anteriores: { pesoliq: null } }, quem),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(ds.alterar).not.toHaveBeenCalled();
  });

  it('produto que não existe no ERP dá 404; valor igual ao do ERP não grava', async () => {
    await expect(
      montar(null).svc.gravar(1, { valores: { pesobruto: 1 }, anteriores: { pesobruto: null } }, quem),
    ).rejects.toBeInstanceOf(NotFoundException);
    const { svc, ds } = montar({ pesobruto: 1 });
    expect(await svc.gravar(5926, { valores: { pesobruto: 1 }, anteriores: { pesobruto: 1 } }, quem)).toMatchObject({
      alterado: false,
    });
    expect(ds.alterar).not.toHaveBeenCalled();
  });

  it('avisa (502) quando o ERP gravou um valor diferente do enviado, mas registra o que ficou', async () => {
    const { svc, prisma } = montar({ pesobruto: null }, { pesobruto: 25 });
    await expect(
      svc.gravar(5926, { valores: { pesobruto: 0.25 }, anteriores: { pesobruto: null } }, quem),
    ).rejects.toBeInstanceOf(BadGatewayException);
    expect(prisma.produto_medidas_log.create).toHaveBeenCalled();
  });
});
