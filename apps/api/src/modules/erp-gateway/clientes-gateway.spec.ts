import { _reiniciarGatewayParaTeste, definirGateway } from './gateway-config.store';
import { GatewayError } from './gateway.client';
import {
  CLIENTES_GW,
  ClienteGw,
  ClientesGatewayService,
  linhaCliente,
  normalizar,
} from './clientes-gateway.service';
import { ClientesEspelhoService, paraParceiro } from './clientes-espelho.service';

const ORIGEM = 'sandbox:id-1';

/** Prisma em memória: só o que os serviços usam. */
function fakePrisma() {
  const cli = new Map<number, any>();
  const chaves = new Map<string, string>();
  const carteira = new Map<number, any>();
  return {
    cli,
    chaves,
    carteira,
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    erp_clientes: {
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const atual = cli.get(where.codparc);
        cli.set(where.codparc, atual ? { ...atual, ...update } : { ...create });
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const l of cli.values()) {
          if (
            l.origem === where.origem &&
            l.removido_no_erp === where.removido_no_erp &&
            !where.codparc.notIn.includes(l.codparc)
          ) {
            Object.assign(l, data);
            count++;
          }
        }
        return { count };
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        for (const [k, l] of [...cli]) if (l.origem !== where.origem.not) cli.delete(k);
      }),
      count: jest.fn(async () => cli.size),
    },
    carteira_vendedores: {
      findUnique: jest.fn(async ({ where }: any) => carteira.get(where.codvend) ?? null),
    },
    settings: {
      findMany: jest.fn(async ({ where }: any) =>
        where.chave.in
          .filter((c: string) => chaves.has(c))
          .map((c: string) => ({ chave: c, valor: chaves.get(c) })),
      ),
      findUnique: jest.fn(async ({ where }: any) =>
        chaves.has(where.chave) ? { chave: where.chave, valor: chaves.get(where.chave) } : null,
      ),
      upsert: jest.fn(async ({ where, create }: any) => void chaves.set(where.chave, create.valor)),
    },
  };
}

const cliente = (cod: number, extra: Record<string, string> = {}): ClienteGw => ({
  codigoCliente: String(cod),
  ativo: true,
  nome: `CLIENTE ${cod}`,
  tipo: 'J',
  cnpjCpf: '07647358000230',
  endereco: {
    logradouro: 'Sao Patricio',
    numero: '182',
    cep: '74453400',
    bairro: { nome: 'IPIRANGA' },
    cidade: {
      nome: 'Goiânia',
      uf: 'GO',
      camposNaoMapeados: { CODCID: '1', CODMUNFIS: '5208707' },
    },
  },
  camposNaoMapeados: {
    CODPARC: String(cod),
    NOMEPARC: `CLIENTE ${cod}`,
    RAZAOSOCIAL: `CLIENTE ${cod} LTDA`,
    CGC_CPF: '07647358000230',
    TIPPESSOA: 'J',
    ATIVO: 'S',
    CLIENTE: 'S',
    FORNECEDOR: 'N',
    BLOQUEAR: 'N',
    CODVEND: '82',
    CODASSESSOR: '0',
    CODTAB: '40',
    CODREG: '20002',
    CODEMPPREF: '',
    CEP: '74453400',
    CODEND: '4427',
    CODBAI: '64',
    CODCID: '1',
    NUMEND: '182',
    COMPLEMENTO: 'QD. 08',
    TELEFONE: '6240081010',
    IDENTINSCESTAD: '102920834',
    LIMCRED: '0',
    DTALTER: '18/06/2024 16:09:17',
    OBSERVACOES: 'Ponto de referência: perto do posto',
    ...extra,
  },
});

/** Gateway falso: `paginas[n]` é a página n (sem filtro); `alteracoes` com filtro. */
function fakeGateway(paginas: ClienteGw[][], alteracoes: ClienteGw[] = []) {
  const chamadas: any[] = [];
  const listar = jest.fn(async (_c: string, _k: string, q: any) => {
    chamadas.push(q);
    if (q.dataHoraAlteracao) {
      return q.page === 0 ? { itens: alteracoes, temMais: false } : { itens: [], temMais: false };
    }
    const itens = paginas[q.page] ?? [];
    return { itens, temMais: q.page < paginas.length - 1 };
  });
  return {
    chamadas,
    listar,
    async *paginar(c: string, k: string, q: any) {
      for (let page = 0; ; page++) {
        const { itens, temMais } = await listar(c, k, { ...q, page });
        if (itens.length) yield itens;
        if (!temMais || !itens.length) return;
      }
    },
  };
}

beforeEach(() => {
  _reiniciarGatewayParaTeste();
  definirGateway({ ambiente: 'sandbox', clientId: 'id-1', clientSecret: 's', xToken: 't' });
});

describe('linhaCliente', () => {
  it('lê o cadastro de camposNaoMapeados e monta a busca sem acento', () => {
    const l = linhaCliente(cliente(172), ORIGEM);
    expect(l).toMatchObject({
      codparc: 172,
      origem: ORIGEM,
      nomeparc: 'CLIENTE 172',
      razaosocial: 'CLIENTE 172 LTDA',
      cgc_cpf: '07647358000230',
      tippessoa: 'J',
      ativo: true,
      cliente: true,
      fornecedor: false,
      codvend: 82,
      codassessor: null,
      codtab: 40,
      codcid: 1,
      codend: 4427,
      codbai: 64,
      numend: '182',
      logradouro: 'Sao Patricio',
      bairro: 'IPIRANGA',
      cidade: 'Goiânia',
      uf: 'GO',
      codigo_ibge: '5208707',
      nome_ordem: 'CLIENTE 172',
    });
    expect(l.busca).toBe('CLIENTE 172 LTDA CLIENTE 172 GOIANIA 07647358000230');
    expect(l.alterado_no_erp).toEqual(new Date(Date.UTC(2024, 5, 18, 16, 9, 17)));
  });

  it('cliente inativo e tipo PF pelos campos documentados', () => {
    const c = cliente(5);
    c.camposNaoMapeados = null;
    c.ativo = false;
    c.tipo = 'PF';
    const l = linhaCliente(c, ORIGEM);
    expect(l.ativo).toBe(false);
    expect(l.tippessoa).toBe('F');
    expect(l.codvend).toBeNull();
  });

  it('normalizar tira acento e junta espaços', () => {
    expect(normalizar('  São   João ')).toBe('SAO JOAO');
  });
});

describe('ClientesGatewayService', () => {
  it('carga completa grava todas as páginas, marca quem sumiu e libera o espelho', async () => {
    const prisma = fakePrisma();
    prisma.cli.set(999, { codparc: 999, origem: ORIGEM, removido_no_erp: false });
    const gw = fakeGateway([[cliente(1), cliente(2)], [cliente(3)]]);
    const svc = new ClientesGatewayService(prisma as any, gw as any);

    expect(await svc.pronto()).toBeNull();
    const s = await svc.sincronizar();

    expect(s.tipo).toBe('completa');
    expect(s.lidos).toBe(3);
    expect(s.removidos).toBe(1);
    expect(prisma.cli.get(999).removido_no_erp).toBe(true);
    expect([...prisma.cli.keys()].sort()).toEqual([1, 2, 3, 999]);
    // Ordem fixa em todas as páginas.
    expect(gw.chamadas.every((q) => q.sort_by === 'codigoCliente' && q.sort_order === 'ASC')).toBe(true);
    expect(prisma.chaves.get(CLIENTES_GW.origem)).toBe(ORIGEM);
    expect(await svc.pronto()).toBe(ORIGEM);
  });

  it('depois da completa, busca só as alterações desde o marco (com folga)', async () => {
    const prisma = fakePrisma();
    const gw = fakeGateway([[cliente(1)]], [cliente(1, { NOMEPARC: 'NOVO NOME' })]);
    const svc = new ClientesGatewayService(prisma as any, gw as any);
    await svc.sincronizar();
    gw.chamadas.length = 0;

    const s = await svc.sincronizar();

    expect(s.tipo).toBe('alteracoes');
    expect(gw.chamadas[0].dataHoraAlteracao).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
    expect(prisma.cli.get(1).nomeparc).toBe('NOVO NOME');
  });

  it('lista vazia na carga completa é erro e não marca ninguém como removido', async () => {
    const prisma = fakePrisma();
    prisma.cli.set(7, { codparc: 7, origem: ORIGEM, removido_no_erp: false });
    const svc = new ClientesGatewayService(prisma as any, fakeGateway([]) as any);

    await expect(svc.sincronizar()).rejects.toThrow(/nenhum cliente/);
    expect(prisma.cli.get(7).removido_no_erp).toBe(false);
    expect(await svc.pronto()).toBeNull();
  });

  it('erro do Gateway no meio da carga não libera o espelho', async () => {
    const prisma = fakePrisma();
    const gw = fakeGateway([[cliente(1)], [cliente(2)]]);
    gw.listar.mockImplementationOnce(async () => {
      throw new GatewayError(503, null, null, 'fora');
    });
    const svc = new ClientesGatewayService(prisma as any, gw as any);

    await expect(svc.sincronizar()).rejects.toThrow('fora');
    expect(await svc.pronto()).toBeNull();
  });

  it('outro Gateway configurado: espelho deixa de valer até nova carga', async () => {
    const prisma = fakePrisma();
    const svc = new ClientesGatewayService(prisma as any, fakeGateway([[cliente(1)]]) as any);
    await svc.sincronizar();
    expect(await svc.pronto()).toBe(ORIGEM);

    definirGateway({ ambiente: 'producao', clientId: 'id-2', clientSecret: 's', xToken: 't' });
    expect(await svc.pronto()).toBeNull();
  });
});

describe('ClientesEspelhoService', () => {
  function montar() {
    const prisma = fakePrisma() as any;
    prisma.erp_clientes.findFirst = jest.fn(async () => null);
    prisma.erp_clientes.findMany = jest.fn(async () => []);
    prisma.erp_clientes.count = jest.fn(async () => 0);
    const espelho = new ClientesEspelhoService(prisma, { pronto: async () => ORIGEM } as any);
    return { prisma, espelho };
  }

  it('carteira: vendedor ou assessor no ERP', async () => {
    const { prisma, espelho } = montar();
    prisma.erp_clientes.count.mockResolvedValue(1);

    expect(await espelho.daCarteira(ORIGEM, 10, 82)).toBe(true);
    expect(prisma.erp_clientes.count.mock.calls[0][0].where).toEqual({
      codparc: 10,
      origem: ORIGEM,
      removido_no_erp: false,
      OR: [{ codvend: 82 }, { codassessor: 82 }],
    });
  });

  it('carteira: com todos_clientes, a base inteira', async () => {
    const { prisma, espelho } = montar();
    prisma.carteira.set(82, { codvend: 82, todos_clientes: true });
    prisma.erp_clientes.count.mockResolvedValue(1);

    expect(await espelho.daCarteira(ORIGEM, 10, 82)).toBe(true);
    expect(prisma.erp_clientes.count.mock.calls[0][0].where.OR).toBeUndefined();
  });

  it('carteira: código inválido não consulta', async () => {
    const { prisma, espelho } = montar();
    expect(await espelho.daCarteira(ORIGEM, 0, 82)).toBe(false);
    expect(await espelho.daCarteira(ORIGEM, 2 ** 40, 82)).toBe(false);
    expect(prisma.erp_clientes.count).not.toHaveBeenCalled();
  });

  it('busca por texto: cada palavra, sem acento, só ativos da carteira', async () => {
    const { prisma, espelho } = montar();
    await espelho.listar(ORIGEM, { term: 'auto  Goiânia', codvend: 82 });

    const where = prisma.erp_clientes.findMany.mock.calls[0][0].where;
    expect(where.AND).toEqual([
      { origem: ORIGEM, removido_no_erp: false, cliente: true },
      { OR: [{ codvend: 82 }, { codassessor: 82 }] },
      { ativo: true },
      { busca: { contains: 'AUTO' } },
      { busca: { contains: 'GOIANIA' } },
    ]);
  });

  it('busca por número: código exato primeiro, depois documento', async () => {
    const { prisma, espelho } = montar();
    const linha = { ...linhaCliente(cliente(123), ORIGEM), sincronizado_em: new Date() };
    prisma.erp_clientes.findFirst.mockResolvedValue(linha);
    prisma.erp_clientes.count.mockResolvedValue(1);
    prisma.erp_clientes.findMany.mockResolvedValue([
      { ...linha, codparc: 7, nomeparc: 'OUTRO' },
    ]);

    const r = await espelho.listar(ORIGEM, { term: '123', limit: 10 });

    expect(r.items.map((p) => p.codparc)).toEqual([123, 7]);
    const busca = prisma.erp_clientes.findMany.mock.calls[0][0];
    expect(busca.take).toBe(9);
    expect(busca.where.AND[1]).toEqual({ codparc: { not: 123 } });
  });

  it('paraParceiro mantém o formato do caminho antigo', () => {
    const p = paraParceiro({ ...linhaCliente(cliente(1), ORIGEM) } as any);
    expect(p).toMatchObject({ codparc: 1, ativo: 'S', cliente: 'S', fornecedor: 'N', numend: '182' });
  });
});
