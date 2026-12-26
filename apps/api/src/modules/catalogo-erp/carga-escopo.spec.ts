import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { _reiniciarGatewayParaTeste, definirGateway } from '../erp-gateway/gateway-config.store';
import { CargaProdutosService } from './carga-produtos.service';

type Linha = Record<string, string | null>;

/** prisma de mentira: INSERT devolve 1, DELETE devolve 2 e fica guardado. */
function prismaFalso() {
  const deletes: { sql: string; vals: unknown[] }[] = [];
  const prisma = {
    $executeRaw: jest.fn(async (strings: TemplateStringsArray, ...vals: unknown[]) => {
      const sql = Array.isArray(strings) ? strings.join('|') : String(strings);
      if (/DELETE/i.test(sql)) {
        deletes.push({ sql, vals });
        return 2;
      }
      return 1;
    }),
    settings: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    erp_produtos: { deleteMany: jest.fn(async () => ({ count: 0 })) },
  };
  return { prisma, deletes };
}

const erpFalso = () => ({
  todas: jest.fn(async () => [] as Linha[]),
  precosDaTabela: jest.fn(async () => new Map<number, number>()),
});

/** lr que devolve as linhas na primeira página (cursor 0) e nada depois. */
function lrDe(linhas: Linha[]) {
  return {
    pagina: jest.fn(async (c: { expressao: string; parametros: { valor: string | number }[] }) => {
      const cursor = c.parametros[c.parametros.length - 1]?.valor ?? 0;
      return cursor === 0 ? { linhas, temMais: false } : { linhas: [], temMais: false };
    }),
  };
}

const produto = (cod: number, codgrupoprod: number): Linha => ({
  CODPROD: String(cod),
  DESCRPROD: `P${cod}`,
  ATIVO: 'S',
  USOPROD: 'R',
  CODGRUPOPROD: String(codgrupoprod),
});

beforeEach(() =>
  definirGateway({ ambiente: 'sandbox', clientId: 't', clientSecret: 's', xToken: 'x' }),
);
afterEach(() => _reiniciarGatewayParaTeste());

describe('CargaProdutosService: carga por escopo', () => {
  it('grupo: lê a subárvore, grava e remove só dentro do grupo (sem limpeza global)', async () => {
    const lr = lrDe([produto(10, 990100)]);
    const erp = erpFalso();
    const { prisma, deletes } = prismaFalso();
    const grupos = {
      permitidos: async () => new Set([990100, 990101]),
      subarvore: async () => [990100, 990101],
      arvore: async () => [],
    };
    const svc = new CargaProdutosService(
      prisma as never,
      lr as never,
      erp as never,
      grupos as never,
    );
    jest.spyOn(svc, 'codigosDe').mockResolvedValue(new Map());

    const s = await svc.sincronizarEscopo({ codgrupoprod: 990100 });

    expect(s.tipo).toBe('escopo');
    expect(s.lidos).toBe(1);
    expect(s.gravados).toBe(1);
    expect(s.removidos).toBe(2);
    // Lê só o escopo do grupo (a subárvore).
    expect(lr.pagina.mock.calls[0][0].expressao).toMatch(/CODGRUPOPROD IN \(990100,990101\)/);
    // Uma remoção, restrita ao grupo e ao sincronizado_em; nunca a global (origem <>).
    expect(deletes).toHaveLength(1);
    expect(deletes[0].sql).toMatch(/DELETE FROM erp_produtos/);
    expect(deletes[0].sql).toMatch(/sincronizado_em </);
    expect(deletes[0].sql).not.toMatch(/origem <>/);
    expect((deletes[0].vals[1] as Prisma.Sql).sql).toMatch(/codgrupoprod/);
  });

  it('produto: lê e remove só esse produto', async () => {
    const lr = lrDe([produto(10, 990100)]);
    const erp = erpFalso();
    const { prisma, deletes } = prismaFalso();
    const grupos = { permitidos: async () => null };
    const svc = new CargaProdutosService(
      prisma as never,
      lr as never,
      erp as never,
      grupos as never,
    );
    jest.spyOn(svc, 'codigosDe').mockResolvedValue(new Map());

    const s = await svc.sincronizarEscopo({ codprod: 10 });

    expect(s.gravados).toBe(1);
    expect(lr.pagina.mock.calls[0][0].expressao).toMatch(/this\.CODPROD = \?/);
    expect(lr.pagina.mock.calls[0][0].parametros[0]).toEqual({ valor: 10, tipo: 'I' });
    expect(deletes).toHaveLength(1);
    expect((deletes[0].vals[1] as Prisma.Sql).sql).toMatch(/codprod/);
    expect(deletes[0].sql).not.toMatch(/origem <>/);
  });

  it('grupo fora dos liberados é negado: não lê nem remove', async () => {
    const lr = lrDe([]);
    const erp = erpFalso();
    const { prisma, deletes } = prismaFalso();
    const grupos = {
      permitidos: async () => new Set([990100]),
      subarvore: async () => [], // 123 não está na subárvore liberada
      arvore: async () => [],
    };
    const svc = new CargaProdutosService(
      prisma as never,
      lr as never,
      erp as never,
      grupos as never,
    );

    await expect(svc.sincronizarEscopo({ codgrupoprod: 123 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(lr.pagina).not.toHaveBeenCalled();
    expect(deletes).toHaveLength(0);
  });
});
