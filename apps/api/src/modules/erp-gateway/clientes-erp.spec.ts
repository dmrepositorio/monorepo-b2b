import { ClientesErpService, paraParceiro } from './clientes-erp.service';
import { GatewayError } from './gateway.client';
import { lerEntidades, LoadRecordsService, POR_PAGINA_LR } from './load-records.service';

/** Resposta do loadRecords com os registros dados (nomes de campo → valores). */
function resposta(linhas: Record<string, string>[], temMais = false) {
  const nomes = linhas.length ? Object.keys(linhas[0]) : ['CODPARC'];
  return {
    status: '1',
    responseBody: {
      entities: {
        hasMoreResult: String(temMais),
        metadata: { fields: { field: nomes.map((name) => ({ name })) } },
        entity:
          linhas.length === 1
            ? Object.fromEntries(nomes.map((n, i) => [`f${i}`, { $: linhas[0][n] }]))
            : linhas.map((l) => Object.fromEntries(nomes.map((n, i) => [`f${i}`, { $: l[n] }]))),
      },
    },
  };
}

/** Gateway falso: guarda os dataSets pedidos e responde pela função dada. */
function fakeGateway(responder: (ds: any) => any) {
  const pedidos: any[] = [];
  return {
    pedidos,
    configurado: true,
    consultar: jest.fn(async (_caminho: string, body: any) => {
      pedidos.push(body.requestBody.dataSet);
      return responder(body.requestBody.dataSet);
    }),
  };
}

function fakePrisma(todos: number[] = []) {
  return {
    carteira_vendedores: {
      findUnique: jest.fn(async ({ where }: any) =>
        todos.includes(where.codvend) ? { codvend: where.codvend, todos_clientes: true } : null,
      ),
      findMany: jest.fn(async () => todos.map((codvend) => ({ codvend }))),
      upsert: jest.fn(async () => undefined),
    },
  };
}

/** Base de clientes falsa, paginada em 50 como o serviço real. */
function base(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    CODPARC: String(i + 1),
    NOMEPARC: `CLIENTE ${i + 1}`,
  }));
}

function montar(responder: (ds: any) => any, todos: number[] = []) {
  const gw = fakeGateway(responder);
  const lr = new LoadRecordsService(gw as any);
  const svc = new ClientesErpService(fakePrisma(todos) as any, lr);
  return { gw, lr, svc };
}

const promotor = (tip: string) => (ds: any) =>
  ds.rootEntity === 'Vendedor' ? resposta([{ CODVEND: '9', TIPVEND: tip }]) : null;

describe('lerEntidades', () => {
  it('troca f0, f1... pelos nomes e vazio vira null; um registro só vem como objeto', () => {
    const r = lerEntidades(resposta([{ CODPARC: '172', NOMEPARC: '', Cidade_NOMECID: 'GOIANIA' }]));
    expect(r.linhas).toEqual([{ CODPARC: '172', NOMEPARC: null, Cidade_NOMECID: 'GOIANIA' }]);
    expect(r.temMais).toBe(false);
  });

  it('sem registros', () => {
    expect(lerEntidades({ status: '1', responseBody: { entities: {} } } as any).linhas).toEqual([]);
  });
});

describe('LoadRecordsService', () => {
  const consulta = { entidade: 'Parceiro', campos: 'CODPARC', expressao: '1 = 1', ordem: 'this.CODPARC' };

  it('faixa junta páginas de 50 e corta no ponto pedido', async () => {
    const todos = base(180);
    const { gw, lr } = montar((ds) => {
      const p = Number(ds.offsetPage);
      const fatia = todos.slice(p * POR_PAGINA_LR, (p + 1) * POR_PAGINA_LR);
      return resposta(fatia, (p + 1) * POR_PAGINA_LR < todos.length);
    });
    const r = await lr.faixa(consulta, 40, 70);
    expect(r.linhas.map((l) => l.CODPARC)).toEqual(todos.slice(40, 110).map((l) => l.CODPARC));
    expect(r.temMais).toBe(true);
    expect(gw.pedidos.map((d) => d.offsetPage).sort()).toEqual(['0', '1', '2']);
  });

  it('faixa no fim da lista: temMais false', async () => {
    const todos = base(60);
    const { lr } = montar((ds) => {
      const p = Number(ds.offsetPage);
      return resposta(todos.slice(p * 50, (p + 1) * 50), (p + 1) * 50 < todos.length);
    });
    const r = await lr.faixa(consulta, 50, 50);
    expect(r.linhas).toHaveLength(10);
    expect(r.temMais).toBe(false);
  });

  it('status diferente de 1 vira GatewayError com a mensagem do ERP', async () => {
    const { lr } = montar(() => ({ status: '0', statusMessage: 'Campo inválido' }));
    await expect(lr.pagina(consulta, 0)).rejects.toThrow(GatewayError);
    await expect(lr.pagina(consulta, 0)).rejects.toThrow('Campo inválido');
  });
});

describe('ClientesErpService', () => {
  it('carteira do vendedor: CODVEND ou CODASSESSOR, por parâmetro', async () => {
    const { svc } = montar(promotor('R'));
    const c = await svc.consulta({ codvend: 9 });
    expect(c.expressao).toContain('(this.CODVEND = ? OR this.CODASSESSOR = ?)');
    expect(c.expressao).toContain(`this.ATIVO = 'S'`);
    expect(c.parametros).toEqual([
      { valor: 9, tipo: 'I' },
      { valor: 9, tipo: 'I' },
    ]);
  });

  it('promotor no ERP (TIPVEND P) vê todos, menos na carteira própria', async () => {
    const { svc } = montar(promotor('P'));
    expect((await svc.consulta({ codvend: 9 })).expressao).not.toContain('CODVEND');
    expect((await svc.consulta({ codvend: 9, propria: true })).expressao).toContain('CODVEND');
  });

  it('"vê todos" do painel libera a base sem perguntar ao ERP', async () => {
    const { svc, gw } = montar(promotor('R'), [9]);
    expect((await svc.consulta({ codvend: 9 })).expressao).not.toContain('CODVEND');
    expect(gw.pedidos).toHaveLength(0);
  });

  it('termo numérico: código exato na frente ou documento contendo', async () => {
    const { svc } = montar(promotor('R'));
    const c = await svc.consulta({ term: '172' });
    expect(c.expressao).toContain('(this.CODPARC = ? OR this.CGC_CPF LIKE ?)');
    expect(c.parametros).toEqual([
      { valor: 172, tipo: 'I' },
      { valor: '%172%', tipo: 'S' },
    ]);
    expect(c.ordem.startsWith('CASE WHEN this.CODPARC = 172 THEN 0 ELSE 1 END')).toBe(true);
  });

  it('CNPJ com pontuação busca só pelos dígitos', async () => {
    const { svc } = montar(promotor('R'));
    const c = await svc.consulta({ term: '07.647.358/0002-30' });
    expect(c.expressao).toContain('this.CGC_CPF LIKE ?');
    expect(c.parametros).toEqual([{ valor: '%07647358000230%', tipo: 'S' }]);
  });

  it('texto: cada palavra sem acento, no nome ou na cidade, sempre por parâmetro', async () => {
    const { svc } = montar(promotor('R'));
    const c = await svc.consulta({ term: "  joão  d'ávila " });
    expect(c.expressao).not.toContain('JOAO');
    expect(c.expressao).toContain('TSICID');
    expect(c.parametros!.map((p) => p.valor)).toEqual(["%JOAO%", "%D'AVILA%", "%JOAO%", "%D'AVILA%"]);
  });

  it('listar: total exato só quando a lista acaba', async () => {
    const todos = base(120);
    const { svc } = montar((ds) => {
      if (ds.rootEntity === 'Vendedor') return resposta([{ CODVEND: '9', TIPVEND: 'R' }]);
      const p = Number(ds.offsetPage);
      return resposta(todos.slice(p * 50, (p + 1) * 50), (p + 1) * 50 < todos.length);
    });
    const p1 = await svc.listar({ limit: 50, pagina: 1 });
    expect(p1.items).toHaveLength(50);
    expect(p1).toMatchObject({ total: 51, total_exato: false });
    const p3 = await svc.listar({ limit: 50, pagina: 3 });
    expect(p3.items).toHaveLength(20);
    expect(p3).toMatchObject({ total: 120, total_exato: true });
  });

  it('porCodigo traz o endereço das entidades ligadas', async () => {
    const { svc, gw } = montar(() =>
      resposta([
        {
          CODPARC: '172',
          NOMEPARC: 'TOP DIESEL',
          CODVEND: '143',
          NUMEND: 'S/N',
          OBSERVACOES: 'Ponto de referência: posto',
          Cidade_NOMECID: 'Aparecida de Goiania',
          Cidade_CODMUNFIS: '5201405',
          Cidade_UnidadeFederativa_UF: 'GO',
          Bairro_NOMEBAI: 'SETOR ROSAS DOS VENTOS',
          Endereco_NOMEEND: 'BR 153',
        },
      ]),
    );
    const c = await svc.porCodigo(172);
    expect(c).toMatchObject({
      codparc: 172,
      codvend: 143,
      numend: 'S/N',
      cidade: 'Aparecida de Goiania',
      uf: 'GO',
      bairro: 'SETOR ROSAS DOS VENTOS',
      logradouro: 'BR 153',
      codigo_ibge: '5201405',
    });
    expect(gw.pedidos[0].criteria.expression.$).toContain(`this.ATIVO = 'S'`);
  });

  it('código inválido nem consulta o ERP', async () => {
    const { svc, gw } = montar(() => resposta([]));
    expect(await svc.porCodigo(0)).toBeNull();
    expect(await svc.daCarteira(-1, 9)).toBe(false);
    expect(gw.pedidos).toHaveLength(0);
  });

  it('daCarteira: cliente de outro vendedor responde false', async () => {
    const { svc } = montar((ds) =>
      ds.rootEntity === 'Vendedor' ? resposta([{ CODVEND: '9', TIPVEND: 'R' }]) : resposta([]),
    );
    expect(await svc.daCarteira(172, 9)).toBe(false);
  });

  it('promotor fica em cache: uma consulta ao Vendedor para várias buscas', async () => {
    const { svc, gw } = montar(promotor('P'));
    await svc.consulta({ codvend: 9 });
    await svc.consulta({ codvend: 9 });
    expect(gw.pedidos.filter((d) => d.rootEntity === 'Vendedor')).toHaveLength(1);
  });

  it('paraParceiro converte códigos para número', () => {
    const p = paraParceiro({ CODPARC: '5', CODVEND: '9', CODCID: null, ATIVO: 'S' } as any);
    expect(p).toMatchObject({ codparc: 5, codvend: 9, codcid: null, ativo: 'S' });
  });
  describe('leituras da carteira no pedido e no check-in', () => {
    const vend = (tip: string) => resposta([{ CODVEND: '9', TIPVEND: tip, APELIDO: ' JOAO ' }]);

    it('endereco: traz tipo do logradouro, bairro, cidade e UF', async () => {
      const { svc, gw } = montar((ds) =>
        ds.rootEntity === 'Vendedor'
          ? vend('R')
          : resposta([
              {
                CODPARC: '172',
                NOMEPARC: 'CLIENTE',
                LATITUDE: '-16,7',
                LONGITUDE: '-49,2',
                NUMEND: '60',
                CEP: '74805100',
                Endereco_TIPO: 'RUA',
                Endereco_NOMEEND: 'FUED JOSE SEBBA',
                Bairro_NOMEBAI: 'JARDIM GOIAS',
                Cidade_NOMECID: 'Goiania',
                Cidade_UnidadeFederativa_UF: 'GO',
              },
            ]),
      );
      const e = await svc.endereco(172, 9);
      expect(e).toEqual({
        codparc: 172,
        nomeparc: 'CLIENTE',
        latitude: '-16,7',
        longitude: '-49,2',
        tipo: 'RUA',
        logradouro: 'FUED JOSE SEBBA',
        numend: '60',
        bairro: 'JARDIM GOIAS',
        cidade: 'Goiania',
        uf: 'GO',
        cep: '74805100',
      });
      const parc = gw.pedidos.find((d) => d.rootEntity === 'Parceiro');
      expect(parc.criteria.expression.$).toContain('this.CODVEND = ? OR this.CODASSESSOR = ?');
    });

    it('endereco sem vendedor não filtra carteira nem lê o Vendedor', async () => {
      const { svc, gw } = montar(() => resposta([]));
      expect(await svc.endereco(172)).toBeNull();
      expect(gw.pedidos).toHaveLength(1);
      expect(gw.pedidos[0].criteria.expression.$).toBe('this.CODPARC = ?');
    });

    it('endereco de promotor não restringe à carteira', async () => {
      const { svc, gw } = montar((ds) => (ds.rootEntity === 'Vendedor' ? vend('P') : resposta([])));
      await svc.endereco(172, 9);
      const parc = gw.pedidos.find((d) => d.rootEntity === 'Parceiro');
      expect(parc.criteria.expression.$).toBe('this.CODPARC = ?');
    });

    it('resumo: nome (ou razão social), documento e Cidade/UF', async () => {
      const { svc } = montar(() =>
        resposta([
          {
            CODPARC: '172',
            NOMEPARC: '',
            RAZAOSOCIAL: ' RAZAO ',
            CGC_CPF: '123',
            Cidade_NOMECID: 'Goiania',
            Cidade_UnidadeFederativa_UF: 'GO',
          },
        ]),
      );
      expect(await svc.resumo(172)).toEqual({ nomeparc: 'RAZAO', cnpj: '123', cidade: 'Goiania/GO' });
    });

    it('apelidoVendedor sem espaços', async () => {
      const { svc } = montar(() => vend('R'));
      expect(await svc.apelidoVendedor(9)).toBe('JOAO');
    });

    it('pedido: só TIPMOV P, códigos em número', async () => {
      const { svc, gw } = montar(() => resposta([{ NUNOTA: '5', CODVEND: '9', CODPARC: '172' }]));
      expect(await svc.pedido(5)).toEqual({ codvend: 9, codparc: 172 });
      expect(gw.pedidos[0].rootEntity).toBe('CabecalhoNota');
      expect(gw.pedidos[0].criteria.expression.$).toContain(`this.TIPMOV = 'P'`);
    });

    it('carteiraAtiva lê página a página e para quando o consumidor para', async () => {
      const todos = base(120);
      const { svc, gw } = montar((ds) => {
        if (ds.rootEntity === 'Vendedor') return vend('R');
        const p = Number(ds.offsetPage);
        const fatia = todos.slice(p * POR_PAGINA_LR, (p + 1) * POR_PAGINA_LR);
        return resposta(fatia, (p + 1) * POR_PAGINA_LR < todos.length);
      });
      const lidas: number[] = [];
      for await (const pg of svc.carteiraAtiva(9)) {
        lidas.push(pg.length);
        if (lidas.length === 2) break;
      }
      expect(lidas).toEqual([50, 50]);
      expect(gw.pedidos.filter((d) => d.rootEntity === 'Parceiro')).toHaveLength(2);

      const tudo: number[] = [];
      for await (const pg of svc.carteiraAtiva(9)) tudo.push(...pg.map((c) => c.codparc));
      expect(tudo).toHaveLength(120);
      expect(tudo[119]).toBe(120);
    });
  });
});
