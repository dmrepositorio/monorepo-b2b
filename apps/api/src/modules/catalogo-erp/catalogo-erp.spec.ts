import { GatewayTimeoutException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { GatewayError } from '../erp-gateway/gateway.client';
import { condExata, condPalavras } from './busca-produtos.service';
import { lerLocais } from './catalogo-config.service';
import {
  CatalogoErpService,
  alternativasVendaveis,
  codigosDosSimilares,
  idsValidos,
} from './catalogo-erp.service';
import { erroAmigavel } from './erro-erp';
import { dataHoraErp, linhaEspelho, somarEstoque } from './espelho-produtos.service';
import { CargaProdutosService } from './carga-produtos.service';
import { escaparLike, limparCodigo, normalizar, palavrasDaBusca } from './normalizar';
import { instanteDe } from '../sync/sync.service';
import { faixaDoGrupo } from '../product/product.service';

type Linha = Record<string, string | null>;

/** LoadRecords de mentira: responde pela entidade e guarda as consultas. */
function lrFalso(resp: (c: any) => Linha[]) {
  const consultas: any[] = [];
  return {
    consultas,
    pagina: jest.fn(async (c: any) => {
      consultas.push(c);
      return { linhas: resp(c), temMais: false };
    }),
    primeiro: jest.fn(async (c: any) => {
      consultas.push(c);
      return resp(c)[0] ?? null;
    }),
  };
}

describe('CatalogoErpService.precosDoCliente', () => {
  const base: Linha[] = [
    { CODPROD: '876', VLRVENDA: '100.31' },
    { CODPROD: '413', VLRVENDA: '5.7931' },
  ];

  function montar(tabela: Linha | null, proprios: Linha[]) {
    const lr = lrFalso((c) => {
      if (c.entidade === 'TabelaPreco') return tabela ? [tabela] : [];
      const codtab = c.parametros[0].valor;
      return codtab === 0 ? base : proprios;
    });
    return { lr, erp: new CatalogoErpService({} as any, lr as any) };
  }

  it('tabela 0: preço base direto, uma consulta só', async () => {
    const { lr, erp } = montar(null, []);
    const p = await erp.precosDoCliente(0, [876, 413, 876]);
    expect([...p]).toEqual([
      [876, 100.31],
      [413, 5.7931],
    ]);
    expect(lr.pagina).toHaveBeenCalledTimes(1);
    expect(lr.consultas[0].expressao).toMatch(/this\.CODPROD IN \(876,413\)/);
    expect(lr.consultas[0].expressao).toMatch(/NVL\(this\.CODLOCAL, 0\) = 0/);
  });

  it('tabela do cliente: preço próprio vence; sem ele, base × (1 + percentual)', async () => {
    const { erp } = montar(
      { NUTAB: '9', CODTAB: '3', DTVIGOR: '01/01/2026', PERCENTUAL: '10', CODTABORIG: null },
      [{ CODPROD: '413', VLRVENDA: '6' }],
    );
    const p = await erp.precosDoCliente(3, [876, 413]);
    expect(p.get(413)).toBe(6);
    expect(p.get(876)).toBe(110.341);
  });

  it('tabela sem percentual e sem preço próprio deixa o produto sem preço (nunca inventa)', async () => {
    const { erp } = montar(
      { NUTAB: '9', CODTAB: '3', DTVIGOR: '01/01/2026', PERCENTUAL: null, CODTABORIG: null },
      [],
    );
    const p = await erp.precosDoCliente(3, [876]);
    expect(p.has(876)).toBe(false);
  });

  it('sem códigos válidos não vai ao ERP', async () => {
    const { lr, erp } = montar(null, []);
    expect((await erp.precosDoCliente(0, [-1, 1.5, NaN])).size).toBe(0);
    expect(lr.pagina).not.toHaveBeenCalled();
  });

  it('CODTAB do cliente vem do Parceiro, com parâmetro ligado', async () => {
    const lr = lrFalso(() => [{ CODPARC: '121', CODTAB: '7' }]);
    const erp = new CatalogoErpService({} as any, lr as any);
    expect(await erp.codtabDoCliente(121)).toBe(7);
    expect(await erp.codtabDoCliente(undefined)).toBe(0);
    expect(lr.consultas[0]).toMatchObject({
      entidade: 'Parceiro',
      expressao: 'this.CODPARC = ?',
      parametros: [{ valor: 121, tipo: 'I' }],
    });
  });
});

describe('regras puras do catálogo', () => {
  it('idsValidos tira repetidos, negativos e não inteiros (seguro para o IN)', () => {
    expect(idsValidos([3, 3, -1, 2.5, NaN, 0, 7])).toEqual([3, 0, 7]);
  });

  it('alternativasVendaveis segue as regras da TGFVOA para vender sem dízima', () => {
    const l = (o: Linha): Linha => ({
      CODPROD: '413',
      CODVOL: 'CX',
      QUANTIDADE: '10',
      DIVIDEMULTIPLICA: 'M',
      CONTROLE: ' ',
      MULTIPVLR: '1',
      Volume_DESCRVOL: 'CAIXA',
      ...o,
    });
    const r = alternativasVendaveis(
      [
        l({}),
        l({ CODVOL: 'PC' }), // a própria unidade padrão
        l({ CODVOL: 'DZ', DIVIDEMULTIPLICA: 'D' }),
        l({ CODVOL: 'LT', CONTROLE: 'A' }),
        l({ CODVOL: 'MT', QUANTIDADE: '1.5' }),
        l({ CODVOL: 'UN', QUANTIDADE: '1' }),
        l({ CODVOL: 'FD', QUANTIDADE: '20', MULTIPVLR: '0' }),
      ],
      () => 'PC',
    );
    expect(r).toEqual([
      { codprod: 413, codvol: 'CX', descrvol: 'CAIXA', fator: 10, multipvlr: 1 },
      { codprod: 413, codvol: 'FD', descrvol: 'CAIXA', fator: 20, multipvlr: 1 },
    ]);
  });

  it('codigosDosSimilares: 1º nível nos dois sentidos e 2º a partir do produto, sem ele', () => {
    const linhas = [
      { CODPROD: '413', CODPRODALT: '665' },
      { CODPROD: '900', CODPRODALT: '413' },
      { CODPROD: '665', CODPRODALT: '1454' },
      { CODPROD: '665', CODPRODALT: '413' },
    ];
    expect(codigosDosSimilares(413, linhas).sort((a, b) => a - b)).toEqual([665, 900, 1454]);
  });

  it('faixaDoGrupo cobre a subárvore pela máscara do código', () => {
    expect(faixaDoGrupo(10500000, 2)).toEqual({ de: 10500000, ate: 10599999 });
    expect(faixaDoGrupo(10000000, 1)).toEqual({ de: 10000000, ate: 19999999 });
  });

  it('normalizar e palavrasDaBusca: sem acento, maiúsculas, sem conectivos', () => {
    expect(normalizar('  Lâmpada   de  Farol ')).toBe('LAMPADA DE FAROL');
    expect(palavrasDaBusca('lâmpada de farol')).toEqual(['LAMPADA', 'FAROL']);
    expect(palavrasDaBusca('de')).toEqual(['DE']);
    expect(limparCodigo('AB-12.3/4 5')).toBe('AB12345');
    expect(escaparLike('50%_a\\b')).toBe('50\\%\\_a\\\\b');
  });

  it('linhaEspelho lê peso e medidas; zero, vazio e lixo viram null', () => {
    const r = linhaEspelho(
      { CODPROD: '7', DESCRPROD: 'X', PESOBRUTO: '1.25', PESOLIQ: '0', ALTURA: '', LARGURA: 'abc', ESPESSURA: '30' } as any,
      [],
      null,
    );
    expect(r).toEqual(
      expect.objectContaining({ pesobruto: 1.25, pesoliq: null, altura: null, largura: null, espessura: 30 }),
    );
  });

  it('linhaEspelho monta a linha de busca e junta os códigos sem repetir', () => {
    const r = linhaEspelho(
      {
        CODPROD: '876',
        DESCRPROD: 'Lanterna Traseira',
        MARCA: 'Cofran',
        REFERENCIA: 'LT-10',
        REFFORN: 'LT10',
        CODVOL: 'PC',
        AGRUPMIN: '2',
        USAIMPAGRUPMIN: 'S',
        CODGRUPOPROD: '10501012',
        DTALTER: '17/12/2026 10:00:00',
      },
      ['7891234', 'LT-10'],
      100.31,
    );
    expect(r).toMatchObject({
      codprod: 876,
      descr_norm: 'LANTERNA TRASEIRA',
      marca_norm: 'COFRAN',
      busca: 'LANTERNA TRASEIRA COFRAN LT-10 LT10',
      codigos: 'LT10 7891234',
      agrupmin: 2,
      impoe_agrup: true,
      codgrupoprod: 10501012,
      preco_base: 100.31,
    });
  });

  it('somarEstoque soma os controles de um mesmo produto, empresa e local', () => {
    expect(
      somarEstoque([
        { CODPROD: '1', CODEMP: '1', CODLOCAL: '100', ESTOQUE: '5', RESERVADO: '1' },
        { CODPROD: '1', CODEMP: '1', CODLOCAL: '100', ESTOQUE: '3', RESERVADO: null },
        { CODPROD: '1', CODEMP: '2', CODLOCAL: '100', ESTOQUE: '4', RESERVADO: '0' },
      ]),
    ).toEqual([
      { codprod: 1, codemp: 1, codlocal: 100, estoque: 8, reservado: 1 },
      { codprod: 1, codemp: 2, codlocal: 100, estoque: 4, reservado: 0 },
    ]);
  });

  it('dataHoraErp e instanteDe usam a hora de Brasília', () => {
    const d = new Date('2026-12-18T13:05:09Z');
    expect(dataHoraErp(d)).toBe('18/12/2026 10:05:09');
    expect(instanteDe('2026-12-18 10:05:09').toISOString()).toBe('2026-12-18T13:05:09.000Z');
  });

  it('lerLocais: vazio ou inválido = todos (null)', () => {
    expect(lerLocais(null)).toBeNull();
    expect(lerLocais('[]')).toBeNull();
    expect(lerLocais('lixo')).toBeNull();
    expect(lerLocais('[100, "200", 100, -1]')).toEqual([100, 200]);
  });
});

describe('SQL da busca no espelho', () => {
  it('termo vai como parâmetro, nunca no texto do SQL', () => {
    const q = Prisma.sql`SELECT 1 WHERE ${condPalavras(["X'--", 'FAROL'], new Set())}`;
    expect(q.sql).not.toMatch(/X'|--|FAROL/);
    expect(q.values).toEqual(expect.arrayContaining(["%X'--%", '%FAROL%']));
  });

  it('palavra com número também procura nos códigos limpos; marca vira filtro exato', () => {
    const q = condPalavras(['LT-10', 'COFRAN'], new Set(['COFRAN']));
    expect(q.sql).toMatch(/busca LIKE \$?\??.*OR codigos LIKE/);
    expect(q.sql).toMatch(/marca_norm = /);
    expect(q.values).toEqual(['%LT-10%', '%LT10%', 'COFRAN']);
  });

  it('código exato: número procura CODPROD e referência; texto só referência', () => {
    expect(condExata('876').values).toEqual([876, '876']);
    expect(condExata(' lt-10 ').values).toEqual(['LT-10']);
    expect(condExata('99999999999').sql).not.toMatch(/codprod =/);
  });
});

describe('erroAmigavel (Gateway → HTTP)', () => {
  it('sem resposta e 502/503/504 viram 504 amigável; sem credenciais, 503', () => {
    expect(erroAmigavel(new GatewayError(0, 'SEM_RESPOSTA', null, 'x'))).toBeInstanceOf(
      GatewayTimeoutException,
    );
    expect(erroAmigavel(new GatewayError(504, 'TIMEOUT', null, 'x'))).toBeInstanceOf(
      GatewayTimeoutException,
    );
    expect(erroAmigavel(new GatewayError(0, 'NAO_CONFIGURADO', null, 'x'))).toBeInstanceOf(
      ServiceUnavailableException,
    );
    const outro = new GatewayError(400, 'BAD_REQUEST', 'campo', 'x');
    expect(erroAmigavel(outro)).toBe(outro);
  });
});

describe('CargaProdutosService: alterações desde o marco', () => {
  it('lê DTALTER e preço alterado (DHALTREG) em consultas separadas, sem repetir produto, e tira quem saiu', async () => {
    const produto = (cod: number, ativo = 'S'): Linha => ({
      CODPROD: String(cod),
      DESCRPROD: `P${cod}`,
      ATIVO: ativo,
      USOPROD: 'R',
    });
    const lr = {
      pagina: jest.fn(async (c: any) => {
        if (/DTALTER/.test(c.expressao)) return { linhas: [produto(10), produto(20, 'N')], temMais: false };
        return { linhas: [produto(30)], temMais: false };
      }),
    };
    const erp = {
      todas: jest.fn(async () => [{ CODPROD: '10' }, { CODPROD: '30' }]),
      precosDaTabela: jest.fn(async () => new Map()),
    };
    const prisma = {
      $executeRaw: jest.fn(async () => 1),
      erp_produtos: { deleteMany: jest.fn(async () => ({ count: 1 })) },
    };
    const svc = new CargaProdutosService(prisma as any, lr as any, erp as any);
    jest.spyOn(svc, 'codigosDe').mockResolvedValue(new Map());
    const s = { lidos: 0, removidos: 0 } as any;

    await (svc as any).alteracoes('sandbox:x', '15/12/2026 00:00:00', s);

    const exprs = lr.pagina.mock.calls.map((c) => c[0].expressao);
    expect(exprs[0]).toMatch(/^this\.DTALTER >= TO_DATE\(\?/);
    expect(exprs.join(' ')).not.toMatch(/TGFEXC/);
    expect(erp.todas).toHaveBeenCalledWith(
      expect.objectContaining({ entidade: 'Excecao', expressao: expect.stringMatching(/DHALTREG >= /) }),
    );
    // O 10 já veio pela DTALTER: só o 30 é relido.
    expect(exprs[1]).toMatch(/^this\.CODPROD IN \(30\) AND this\.CODPROD > \?/);
    expect(prisma.erp_produtos.deleteMany).toHaveBeenCalledWith({ where: { codprod: { in: [20] } } });
    expect(s.lidos).toBe(3);
  });
});
