import { CatalogoErpService } from '../catalogo-erp/catalogo-erp.service';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { GatewayError } from '../erp-gateway/gateway.client';
import {
  _reiniciarGatewayParaTeste,
  definirNotaModelo,
} from '../erp-gateway/gateway-config.store';
import {
  CorpoPedido,
  horaBr,
  isoDeBr,
  mensagemErp,
  PedidoErpService,
} from './pedido-erp.service';

const MODELO = { NUNOTA: '3369209', CODEMP: '1', CODTIPOPER: '1002', CODTIPVENDA: '42' };

function montar() {
  const gw = {
    post: jest.fn(),
    put: jest.fn(),
    servico: jest.fn(),
    dormir: jest.fn(async () => {}),
  };
  const lr = {
    primeiro: jest.fn(async (c: any) => (c.campos.startsWith('NUNOTA,CODEMP') ? MODELO : null)),
    pagina: jest.fn(async (_c: any, _p?: number): Promise<any> => ({ linhas: [], temMais: false })),
    faixa: jest.fn(async (_c: any, _i?: number, _q?: number): Promise<any> => ({ linhas: [], temMais: false })),
  };
  const erp = new PedidoErpService(gw as any, lr as any, new CatalogoErpService(gw as any, lr as any));
  return { gw, lr, erp };
}

const CTX = { codemp: 1, codparc: 121, codvend: 9, codtipvenda: 42 };

const CORPO: CorpoPedido = {
  data: '17/12/2026',
  hora: '10:00:00',
  codparc: 121,
  codvend: 9,
  codtipvenda: 42,
  observacao: 'Obs\n[B2B abc vendedor]',
  tipfrete: 'S',
  cif_fob: 'F',
  vlrfrete: 12.5,
  codparctransp: 7,
  entrega: { codcontato: 3, codcid: 10, coduf: 2 },
  itens: [
    {
      codprod: 876,
      codvol: 'PC',
      quantidade: 2,
      valor_unitario: 100.31,
      valor_desconto: 10,
      codlocal: 20510341,
      controle: ' ',
    },
    {
      codprod: 413,
      codvol: 'CX',
      quantidade: 1,
      valor_unitario: 57.931,
      valor_desconto: 0,
      codlocal: 10020511,
      controle: '',
    },
  ],
};

beforeEach(() => {
  _reiniciarGatewayParaTeste();
  definirNotaModelo(3369209);
});

describe('funções de apoio', () => {
  it('mensagemErp tira o ruído do Oracle e do server.log', () => {
    expect(
      mensagemErp(
        'ORA-20101: \r\rOperação Não Permitida!\r\rProduto com preço de R$ 0,01\nORA-06512: em "SANKHYA.TRG"',
      ),
    ).toBe('Operação Não Permitida! Produto com preço de R$ 0,01');
    expect(
      mensagemErp(
        'Erro na API Gateway: Campos não informados no itens[ 1 ]: [controle] - Consulte o server.log para maiores informações!',
      ),
    ).toBe('Campos não informados no itens[ 1 ]: [controle]');
    expect(mensagemErp(null)).toBe('O ERP recusou a operação.');
  });

  it('isoDeBr converte data do ERP', () => {
    expect(isoDeBr('17/12/2026')).toBe('2026-12-17');
    expect(isoDeBr('17/12/2026 22:36:09')).toBe('2026-12-17');
    expect(isoDeBr(null)).toBeNull();
  });

  it('horaBr tem segundos (o ERP recusa dois pedidos na mesma hora)', () => {
    expect(horaBr(new Date('2026-12-17T13:05:09Z'))).toBe('10:05:09');
  });
});

describe('PedidoErpService', () => {
  it('sem nota modelo configurada, recusa com 503 sem chamar o ERP', async () => {
    _reiniciarGatewayParaTeste();
    const { erp, lr } = montar();
    await expect(erp.notaModelo()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(lr.primeiro).not.toHaveBeenCalled();
  });

  it('lê a nota modelo uma vez e guarda', async () => {
    const { erp, lr } = montar();
    await erp.notaModelo();
    const m = await erp.notaModelo();
    expect(m).toEqual({ nunota: 3369209, codemp: 1, codtipoper: 1002, codtipvenda: 42 });
    expect(lr.primeiro).toHaveBeenCalledTimes(1);
  });

  it('inclui pelo REST com nota modelo, colunas do dicionário e itens sem impostos', async () => {
    const { erp, gw } = montar();
    gw.post.mockResolvedValue({ retorno: { codigoPedido: '3369444' } });
    await expect(erp.incluir({ ...CORPO })).resolves.toBe(3369444);
    const [caminho, corpo] = gw.post.mock.calls[0];
    expect(caminho).toBe('/v1/vendas/pedidos');
    expect(corpo).toEqual({
      notaModelo: 3369209,
      data: '17/12/2026',
      hora: '10:00:00',
      codigoCliente: 121,
      codigoVendedor: 9,
      CODTIPVENDA: 42,
      observacao: 'Obs\n[B2B abc vendedor]',
      TIPFRETE: 'S',
      CIF_FOB: 'F',
      valorFrete: 12.5,
      CODPARCTRANSP: 7,
      CODCONTATOENTREGA: 3,
      CODCIDDESTINO: 10,
      CODUFDESTINO: 2,
      valorTotal: 258.55,
      itens: [
        {
          sequencia: 1,
          codigoProduto: 876,
          unidade: 'PC',
          quantidade: 2,
          valorUnitario: 100.31,
          valorDesconto: 10,
          codigoLocalEstoque: 20510341,
          controle: ' ',
        },
        {
          sequencia: 2,
          codigoProduto: 413,
          unidade: 'CX',
          quantidade: 1,
          valorUnitario: 57.931,
          codigoLocalEstoque: 10020511,
          controle: ' ',
        },
      ],
    });
    expect(corpo).not.toHaveProperty('financeiros');
    expect(corpo.itens[0]).not.toHaveProperty('impostos');
  });

  it('repete uma vez quando o ERP acusa pedido igual na mesma hora', async () => {
    const { erp, gw } = montar();
    gw.post
      .mockRejectedValueOnce(
        new GatewayError(400, null, 'Já existe um registro de venda com estes dados', 'x'),
      )
      .mockResolvedValueOnce({ retorno: { codigoPedido: 5 } });
    await expect(erp.incluir({ ...CORPO })).resolves.toBe(5);
    expect(gw.post).toHaveBeenCalledTimes(2);
    expect(gw.dormir).toHaveBeenCalledWith(1100);
  });

  it('recusa do ERP vira 400 com a mensagem limpa', async () => {
    const { erp, gw } = montar();
    gw.post.mockRejectedValue(
      new GatewayError(
        400,
        null,
        'Campos não informados no itens[ 1 ]: [controle, codigoLocalEstoque] - Consulte o server.log para maiores informações!',
        'Erro na API Gateway: ...',
      ),
    );
    const e = await erp.incluir({ ...CORPO }).catch((x) => x);
    expect(e).toBeInstanceOf(BadRequestException);
    expect(e.message).toBe('Campos não informados no itens[ 1 ]: [controle, codigoLocalEstoque]');
  });

  it('timeout (sem resposta) não vira 400: sobe o GatewayError para a recuperação', async () => {
    const { erp, gw } = montar();
    gw.post.mockRejectedValue(new GatewayError(0, 'SEM_RESPOSTA', null, 'Gateway não respondeu'));
    await expect(erp.incluir({ ...CORPO })).rejects.toBeInstanceOf(GatewayError);
  });

  it('altera pelo PUT sem nota modelo no corpo', async () => {
    const { erp, gw } = montar();
    gw.put.mockResolvedValue({});
    await erp.alterar(3369444, { ...CORPO, entrega: null });
    const [caminho, corpo] = gw.put.mock.calls[0];
    expect(caminho).toBe('/v1/vendas/pedidos/3369444');
    expect(corpo).not.toHaveProperty('notaModelo');
    expect(corpo).not.toHaveProperty('CODCONTATOENTREGA');
  });

  it('preço por produto e unidade; lote recusado é refeito um a um', async () => {
    const { erp, gw } = montar();
    gw.post.mockImplementation(async (_c: string, body: any) => {
      if (body.produtos.some((p: any) => p.codigoProduto === 111)) {
        throw new GatewayError(400, null, 'Nenhum preço foi encontrado', 'x');
      }
      // O REST repete o produto e devolve na unidade pedida.
      return {
        produtos: body.produtos.flatMap((p: any) => [
          { codigoProduto: p.codigoProduto, unidade: p.unidade, valor: p.unidade === 'CX' ? 57.931 : 100.31 },
          { codigoProduto: p.codigoProduto, unidade: p.unidade, valor: 1 },
        ]),
      };
    });
    const precos = await erp.precos(CTX, [
      { codprod: 876, codvol: 'PC', quantidade: 2 },
      { codprod: 413, codvol: 'CX', quantidade: 1 },
      { codprod: 111, codvol: 'PT', quantidade: 1 },
    ]);
    expect([...precos]).toEqual([
      ['876|PC', 100.31],
      ['413|CX', 57.931],
    ]);
    const corpo = gw.post.mock.calls[0][1];
    expect(corpo).toMatchObject({
      codigoEmpresa: 1,
      codigoCliente: 121,
      codigoVendedor: 9,
      codigoTipoOperacao: 1002,
      codigoTipoNegociacao: 42,
    });
    expect(gw.post).toHaveBeenCalledTimes(4);
  });

  it('simulador: devolve local e controle; recusa vira 400 com o produto', async () => {
    const { erp, gw } = montar();
    gw.servico
      .mockResolvedValueOnce({
        status: '1',
        responseBody: { itens: [{ codLocal: 20510341, controle: ' ' }] },
      })
      .mockResolvedValueOnce({
        status: '0',
        statusMessage:
          'ORA-20101: \r\rProduto com estoque com preço de R$ 0,01, não é permitido a venda!\nORA-06512: x',
      });
    await expect(erp.simular(CTX, { codprod: 876, qtdneg: 2, vlrunit: 100.31 })).resolves.toEqual({
      codlocal: 20510341,
      controle: ' ',
    });
    const corpo = gw.servico.mock.calls[0][1];
    expect(corpo.requestBody).toEqual({
      cabecalho: {
        nuNotaModelo: 3369209,
        codTipOper: 1002,
        codParc: 121,
        codEmp: 1,
        codVend: 9,
        codTipVend: 42,
      },
      item: { codProd: 876, qtdNeg: 2, vlrUnit: 100.31, vlrTot: 200.62 },
    });
    const e = await erp.simular(CTX, { codprod: 1, qtdneg: 1, vlrunit: 1 }).catch((x) => x);
    expect(e).toBeInstanceOf(BadRequestException);
    expect(e.message).toBe(
      'Produto 1: Produto com estoque com preço de R$ 0,01, não é permitido a venda!',
    );
  });

  it('unidades: padrão com fator 1 e só alternativas que multiplicam, sem controle', async () => {
    const { erp, lr } = montar();
    lr.pagina.mockImplementation(async (c: any) => {
      if (c.entidade === 'Produto') {
        return {
          linhas: [{ CODPROD: '413', CODVOL: 'PC', Volume_DESCRVOL: 'PEÇA' }],
          temMais: false,
        };
      }
      return {
        linhas: [
          { CODPROD: '413', CODVOL: 'CX', QUANTIDADE: '10', MULTIPVLR: '1', DIVIDEMULTIPLICA: 'M', CONTROLE: null, Volume_DESCRVOL: 'CAIXA' },
          { CODPROD: '413', CODVOL: 'UN', QUANTIDADE: '25', MULTIPVLR: '1', DIVIDEMULTIPLICA: 'D', CONTROLE: null },
          { CODPROD: '413', CODVOL: 'PC', QUANTIDADE: '2', DIVIDEMULTIPLICA: 'M', CONTROLE: null },
          { CODPROD: '413', CODVOL: 'KG', QUANTIDADE: '2.5', DIVIDEMULTIPLICA: 'M', CONTROLE: null },
        ],
        temMais: false,
      };
    });
    expect(await erp.unidades([413, 413])).toEqual([
      { codprod: 413, codvol: 'PC', descrvol: 'PEÇA', fator: 1, multipvlr: 1 },
      { codprod: 413, codvol: 'CX', descrvol: 'CAIXA', fator: 10, multipvlr: 1 },
    ]);
  });

  it('lista com busca por nome usa subconsulta no parceiro e ordena do mais novo', async () => {
    const { erp, lr } = montar();
    lr.faixa.mockResolvedValue({
      linhas: [
        { NUNOTA: '10', DTNEG: '17/12/2026', VLRNOTA: '5.5', STATUSNOTA: 'A', Parceiro_NOMEPARC: 'REAL' },
      ],
      temMais: false,
    });
    const r = await erp.listar({ codvend: 9, busca: 'real auto', pagina: 2, limite: 20 });
    expect(r[0]).toMatchObject({ nunota: 10, dtneg: '2026-12-17', vlrnota: 5.5, nomeparc: 'REAL' });
    const [consulta, inicio, qtd] = lr.faixa.mock.calls[0];
    expect(consulta.expressao).toContain("this.TIPMOV = 'P'");
    expect(consulta.expressao).toContain('this.CODVEND = ?');
    expect(consulta.expressao).toContain('SELECT P.CODPARC FROM TGFPAR P');
    expect(consulta.parametros).toContainEqual({ valor: '%REAL AUTO%', tipo: 'S' });
    expect(consulta.ordem).toBe('this.DTNEG DESC, this.NUNOTA DESC');
    expect([inicio, qtd]).toEqual([20, 20]);
    expect(consulta.expressao).toContain('this.DTNEG >= TRUNC(SYSDATE) - 365');
  });

  it('limita a lista a 12 meses, menos quando busca por nunotas conhecidos', async () => {
    const { erp, lr } = montar();
    lr.faixa.mockResolvedValue({ linhas: [], temMais: false });
    await erp.listar({ codvend: 9, limite: 10 });
    await erp.listar({ codparc: 121, limite: 10 });
    await erp.listar({ nunotas: [5, 6], limite: 10 });
    const expressoes = lr.faixa.mock.calls.map((c) => c[0].expressao as string);
    expect(expressoes[0]).toContain('this.DTNEG >= TRUNC(SYSDATE) - 365');
    expect(expressoes[1]).toContain('this.DTNEG >= TRUNC(SYSDATE) - 365');
    expect(expressoes[2]).toContain('this.NUNOTA IN (5,6)');
    expect(expressoes[2]).not.toContain('DTNEG');
  });
});
