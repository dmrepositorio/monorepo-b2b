import { ConflictException, HttpException, NotFoundException } from '@nestjs/common';
import { _reiniciarGatewayParaTeste, definirGateway } from './gateway-config.store';
import { GatewayClient, GatewayError } from './gateway.client';
import { dataIso, FinanceiroClienteService, hojeBrasilia, mesesAtras } from './financeiro-cliente.service';

const receita = (o: Record<string, unknown> = {}) => ({
  codigoFinanceiro: 10,
  codigoParceiro: 172,
  numeroNota: 794184,
  codigoNota: 3159371,
  numeroParcela: 1,
  nomeEmpresa: 'SOCIAL ',
  dataNegociacao: '2026-11-01 00:00:00',
  dataVencimento: '2026-12-01 00:00:00',
  valorParcela: 100.1,
  boleto: { codigoBarras: '001', nossoNumero: '285739', linhaDigitavel: '00190.00009' },
  ...o,
});

const nfe = (o: Record<string, unknown> = {}) => ({
  codigoNota: '3159371',
  codigoCliente: '172',
  numeroNota: '794184',
  serieNota: '1',
  nomeEmpresa: 'SOCIAL ',
  dataNegociacao: '30/06/2025',
  valorNota: '113.52',
  nomeTipoOperacao: 'VENDA NF-E',
  nomeVendedor: 'FERNANDAM',
  chaveNFe: '5225',
  numeroProtocoloNFe: '1522',
  ...o,
});

function montar(respostas: Record<string, unknown>[]) {
  const pedidos: { caminho: string; query: any }[] = [];
  const gw = {
    configurado: true,
    listar: jest.fn(async (caminho: string, chave: string, query: any) => {
      pedidos.push({ caminho, query });
      const r = respostas.shift() ?? {};
      const itens = (r as any)[chave] ?? [];
      return { itens, temMais: (r as any).temMais === true };
    }),
    baixar: jest.fn(async (caminho: string) => ({
      conteudo: Buffer.from('%PDF-1.4'),
      tipo: 'application/pdf',
      nome: caminho.includes('danfe') ? 'DANFE-3159371.pdf' : 'boleto.pdf',
    })),
    consultar: jest.fn(async () => ({
      status: '1',
      responseBody: { boleto: { valor: 'boleto_67D004215B7F9359' } },
    })),
  };
  const lr = {
    primeiro: jest.fn(async () => ({
      NUFIN: '10',
      CODPARC: '172',
      CODEMP: '1',
      CODBCO: '1',
      CODCTABCOINT: '87',
      CODTIPTIT: '4',
      NOSSONUM: '0000285772',
      RECDESP: '1',
      DHBAIXA: null,
    })),
  };
  return { svc: new FinanceiroClienteService(gw as any, lr as any), gw, lr, pedidos };
}

describe('FinanceiroClienteService', () => {
  beforeAll(() => {
    jest.useFakeTimers({ now: new Date('2026-12-17T15:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
  });
  afterAll(() => jest.useRealTimers());

  it('títulos: só abertos e reais, do cliente, com atraso e totais', async () => {
    const { svc, pedidos } = montar([
      {
        financeiros: [
          receita(),
          receita({ codigoFinanceiro: 11, dataVencimento: '2026-12-20 00:00:00', valorParcela: 50, boleto: {} }),
          receita({ codigoFinanceiro: 99, codigoParceiro: 1 }),
        ],
      },
    ]);
    const r = await svc.titulos(172);
    expect(pedidos[0]).toEqual({
      caminho: '/v1/financeiros/receitas',
      query: expect.objectContaining({ codigoParceiro: 172, statusFinanceiro: 1, tipoFinanceiro: 1, page: 1 }),
    });
    expect(r.titulos.map((t) => t.codigo)).toEqual([10, 11]);
    expect(r.titulos[0]).toMatchObject({
      empresa: 'SOCIAL',
      nota_codigo: 3159371,
      emissao: '2026-11-01',
      vencimento: '2026-12-01',
      vencido: true,
      dias_atraso: 16,
      boleto: true,
      linha_digitavel: '00190.00009',
    });
    expect(r.titulos[1]).toMatchObject({ vencido: false, dias_atraso: 0, boleto: false, linha_digitavel: null });
    expect(r).toMatchObject({ quantidade: 2, total_aberto: 150.1, total_vencido: 100.1 });
  });

  it('títulos: segue as páginas (a primeira é 1) até acabar', async () => {
    const { svc, pedidos } = montar([
      { financeiros: [receita()], temMais: true },
      { financeiros: [receita({ codigoFinanceiro: 11 })] },
    ]);
    const r = await svc.titulos(172);
    expect(pedidos.map((p) => p.query.page)).toEqual([1, 2]);
    expect(r.quantidade).toBe(2);
  });

  it('boleto: só de título em aberto do cliente e com boleto registrado', async () => {
    const { svc, gw } = montar([
      { financeiros: [receita()] },
      { financeiros: [receita()] },
      { financeiros: [receita({ boleto: {} })] },
    ]);
    await expect(svc.boleto(172, 10)).resolves.toMatchObject({ tipo: 'application/pdf' });
    expect(gw.baixar).toHaveBeenCalledWith('/v1/financeiros/10/boletos');
    await expect(svc.boleto(172, 999)).rejects.toThrow(NotFoundException);
    await expect(svc.boleto(172, 10)).rejects.toThrow(ConflictException);
  });

  it('boleto: REST falhou → reimprime pelo BoletoSP com a conta do título', async () => {
    const { svc, gw, lr } = montar([{ financeiros: [receita()] }]);
    gw.baixar.mockRejectedValueOnce(new GatewayError(400, 'BAD_REQUEST', 'JREvaluator', 'x'));
    const a = await svc.boleto(172, 10);
    expect(a).toEqual({ conteudo: Buffer.from('%PDF-1.4'), tipo: 'application/pdf', nome: 'boleto-10.pdf' });
    expect(lr.primeiro).toHaveBeenCalledWith(
      expect.objectContaining({ entidade: 'Financeiro', parametros: [{ valor: 10, tipo: 'I' }] }),
    );
    const [caminho, body] = gw.consultar.mock.calls[0] as unknown as [string, any];
    expect(caminho).toContain('serviceName=BoletoSP.buildPreVisualizacao');
    expect(body.requestBody.configBoleto).toMatchObject({
      reimprimir: true,
      gerarNumeroBoleto: false,
      codCtaBcoInt: 87,
      codigoConta: 87,
      codBco: 1,
      codEmp: 1,
      tipoTitulo: '4',
      titulo: [{ $: 10 }],
    });
    expect(gw.baixar).toHaveBeenLastCalledWith(
      '/gateway/v1/mge/visualizadorArquivos.mge?chaveArquivo=boleto_67D004215B7F9359&forcarDownload=S',
    );
  });

  it('boleto: BoletoSP não imprime título de outro cliente', async () => {
    const { svc, gw, lr } = montar([{ financeiros: [receita()] }]);
    gw.baixar.mockRejectedValueOnce(new GatewayError(400, 'BAD_REQUEST', 'JREvaluator', 'x'));
    lr.primeiro.mockResolvedValueOnce({ NUFIN: '10', CODPARC: '999', RECDESP: '1', NOSSONUM: '1', CODCTABCOINT: '87' } as any);
    await expect(svc.boleto(172, 10)).rejects.toThrow(NotFoundException);
    expect(gw.consultar).not.toHaveBeenCalled();
  });

  it('boleto: REST e BoletoSP falharam → 502 com orientação', async () => {
    const { svc, gw } = montar([{ financeiros: [receita()] }]);
    gw.baixar.mockRejectedValueOnce(new GatewayError(400, 'BAD_REQUEST', 'JREvaluator', 'x'));
    gw.consultar.mockResolvedValueOnce({ status: '0', statusMessage: 'Conta inválida' } as any);
    const erro = await svc.boleto(172, 10).catch((e) => e);
    expect(erro).toBeInstanceOf(HttpException);
    expect(erro.getStatus()).toBe(502);
    expect(erro.message).toContain('linha digitável');
  });

  it('notas: últimos 12 meses, todas as páginas do Gateway, mais recentes primeiro', async () => {
    const { svc, pedidos } = montar([
      {
        nota: [
          nfe({ codigoNota: '1', dataNegociacao: '10/03/2026' }),
          nfe({ codigoNota: '2', dataNegociacao: '05/12/2026' }),
          nfe({ codigoNota: '3', dataNegociacao: '20/07/2026', codigoCliente: '999' }),
        ],
        temMais: true,
      },
      { nota: [nfe({ codigoNota: '4', dataNegociacao: '01/11/2026' }), nfe({ codigoNota: '1', dataNegociacao: '10/03/2026' })] },
    ]);
    const r = await svc.notas(172);
    expect(pedidos.map((x) => x.query)).toEqual([
      { codigoCliente: 172, dataNegociacaoInicio: '17/12/2025', page: 0 },
      { codigoCliente: 172, dataNegociacaoInicio: '17/12/2025', page: 1 },
    ]);
    expect(r.notas.map((n) => n.codigo)).toEqual([2, 4, 1]);
    expect(r).toMatchObject({ pagina: 0, tem_mais: false, total: 3, meses: 12, desde: '2025-12-17', incompleto: false });
  });

  it('notas: pagina 30 por vez e aceita período maior', async () => {
    const muitas = Array.from({ length: 45 }, (_, i) =>
      nfe({ codigoNota: String(i + 1), dataNegociacao: `${String((i % 28) + 1).padStart(2, '0')}/06/2026` }),
    );
    const { svc, pedidos } = montar([{ nota: muitas }]);
    const r = await svc.notas(172, 1, 36);
    expect(pedidos[0].query.dataNegociacaoInicio).toBe('17/12/2023');
    expect(r.notas).toHaveLength(15);
    expect(r).toMatchObject({ pagina: 1, tem_mais: false, total: 45, meses: 36 });
  });

  it('nota ainda sem número (0) vira null', async () => {
    const { svc } = montar([{ nota: [nfe({ numeroNota: '0' })] }]);
    expect((await svc.notas(172)).notas[0].numero).toBeNull();
  });

  it('mesesAtras ajusta o fim do mês', () => {
    expect(mesesAtras('2026-03-31', 1)).toBe('2026-02-28');
    expect(mesesAtras('2026-12-17', 12)).toBe('2025-12-17');
  });

  it('notas: DANFE só com chave e protocolo', async () => {
    const { svc } = montar([{ nota: [nfe(), nfe({ codigoNota: '990280756', chaveNFe: '', numeroProtocoloNFe: '' })] }]);
    const r = await svc.notas(172, 0);
    const [autorizada, semDanfe] = [3159371, 990280756].map((c) => r.notas.find((n) => n.codigo === c)!);
    expect(autorizada).toEqual({
      codigo: 3159371,
      numero: 794184,
      serie: '1',
      empresa: 'SOCIAL',
      emissao: '2025-06-30',
      valor: 113.52,
      operacao: 'VENDA NF-E',
      vendedor: 'FERNANDAM',
      chave: '5225',
      danfe: true,
    });
    expect(semDanfe.danfe).toBe(false);
  });

  it('danfe: confere que a nota é do cliente antes de baixar', async () => {
    const { svc, gw, pedidos } = montar([
      { nota: [nfe()] },
      { nota: [] },
      { nota: [nfe({ codigoCliente: '999' })] },
      { nota: [nfe({ chaveNFe: '' })] },
    ]);
    await expect(svc.danfe(172, 3159371)).resolves.toMatchObject({ nome: 'DANFE-3159371.pdf' });
    expect(pedidos[0].query).toEqual({ codigoCliente: 172, codigoNota: 3159371 });
    expect(gw.baixar).toHaveBeenCalledWith('/v1/vendas/nfe/3159371/danfe');
    await expect(svc.danfe(172, 3159371)).rejects.toThrow(NotFoundException);
    await expect(svc.danfe(172, 3159371)).rejects.toThrow(NotFoundException);
    await expect(svc.danfe(172, 3159371)).rejects.toThrow(ConflictException);
    expect(gw.baixar).toHaveBeenCalledTimes(1);
  });

  it('sem a API Gateway configurada responde 503', async () => {
    const svc = new FinanceiroClienteService({ configurado: false } as any, {} as any);
    await expect(svc.titulos(172)).rejects.toThrow('API Gateway');
    await expect(svc.notas(172)).rejects.toThrow('API Gateway');
  });

  it('datas do Gateway e hoje em Brasília', () => {
    expect(dataIso('2025-10-30 00:00:00')).toBe('2025-10-30');
    expect(dataIso('30/06/2025')).toBe('2025-06-30');
    expect(dataIso('')).toBeNull();
    // 01:00 UTC ainda é o dia anterior em Brasília.
    expect(hojeBrasilia(new Date('2026-12-18T01:00:00Z'))).toBe('2026-12-17');
  });
});

describe('GatewayClient.baixar', () => {
  beforeEach(() => {
    _reiniciarGatewayParaTeste();
    definirGateway({ ambiente: 'sandbox', clientId: 'a', clientSecret: 'b', xToken: 'c' });
  });

  function cliente(resposta: () => Response) {
    const c = new GatewayClient();
    c.fetch = jest.fn(async (url: any) =>
      String(url).endsWith('/authenticate')
        ? new Response(JSON.stringify({ access_token: 't', expires_in: 300 }), { status: 200 })
        : resposta(),
    ) as any;
    c.dormir = jest.fn(async () => {});
    return c;
  }

  it('devolve o PDF, o tipo e o nome do arquivo', async () => {
    const c = cliente(
      () =>
        new Response(Buffer.from('%PDF-1.4'), {
          status: 200,
          headers: {
            'content-type': 'application/pdf;charset=UTF-8',
            'content-disposition': 'attachment; filename="DANFE-3159371.pdf"',
          },
        }),
    );
    const a = await c.baixar('/v1/vendas/nfe/3159371/danfe');
    expect(a.conteudo.toString()).toBe('%PDF-1.4');
    expect(a.tipo).toBe('application/pdf');
    expect(a.nome).toBe('DANFE-3159371.pdf');
  });

  it('erro em JSON vira GatewayError com o detalhe', async () => {
    const c = cliente(
      () =>
        new Response(
          JSON.stringify({
            statusCode: 409,
            error: { code: 'CONFLICT', details: 'Documento informado nao e uma NF-e modelo 55 autorizada.' },
          }),
          { status: 409, headers: { 'content-type': 'application/json' } },
        ),
    );
    const e = await c.baixar('/v1/vendas/nfe/1/danfe').catch((x) => x);
    expect(e).toBeInstanceOf(GatewayError);
    expect(e.status).toBe(409);
    expect(e.detalhe).toContain('NF-e modelo 55');
  });
});
