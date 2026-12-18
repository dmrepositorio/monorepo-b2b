import 'reflect-metadata';
import { GatewayTimeoutException, NotFoundException } from '@nestjs/common';
import { GatewayError } from '../erp-gateway/gateway.client';
import { fakeCatalogo, produtoEspelho } from './testing/fake-catalogo';

/**
 * ProductService pela API Gateway: a lista vem do espelho (BuscaProdutosService),
 * preço e saldo ao vivo do ERP (CatalogoErpService), sem SankhyaRepository.
 * O que se testa é a orquestração e os caches: preço e saldo nunca cacheados.
 */

describe('ProductService.findSimilares (Gateway)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('1ª chamada lê os alternativos pelo REST; a 2ª reaproveita a lista e as unidades, com preço e saldo ao vivo', async () => {
    const { erp, busca, servico } = fakeCatalogo();
    erp.alternativos.mockResolvedValue([665, 1454]);

    const r1 = await servico.findSimilares({ codprod: 413, codemp: 1, codparc: 121 });
    expect(r1.produtos.map((p) => p.codprod)).toEqual([665, 1454]);
    expect(r1.produtos[0]).toMatchObject({ preco: 10, disponivel: 5, preco_original: null });
    expect(busca.porCodprods).toHaveBeenCalledWith([665, 1454], 100);
    expect(erp.alternativos).toHaveBeenCalledTimes(1);
    expect(erp.unidades).toHaveBeenCalledTimes(1);

    await servico.findSimilares({ codprod: 413, codemp: 1, codparc: 121 });
    expect(erp.alternativos).toHaveBeenCalledTimes(1);
    expect(erp.unidades).toHaveBeenCalledTimes(1);
    expect(erp.codtabDoCliente).toHaveBeenCalledTimes(1);
    // Preço e saldo: ao vivo nas duas.
    expect(erp.precosDoCliente).toHaveBeenCalledTimes(2);
    expect(erp.disponivel).toHaveBeenCalledTimes(2);
  });

  it('produto sem similares não volta ao ERP na 2ª chamada', async () => {
    const { erp, servico } = fakeCatalogo();
    erp.alternativos.mockResolvedValue([]);

    expect(await servico.findSimilares({ codprod: 9, codemp: 1 })).toEqual({ produtos: [] });
    expect(await servico.findSimilares({ codprod: 9, codemp: 1 })).toEqual({ produtos: [] });
    expect(erp.alternativos).toHaveBeenCalledTimes(1);
    expect(erp.precosDoCliente).not.toHaveBeenCalled();
  });

  it('não mistura tabela entre clientes e não resolve tabela com semPreco', async () => {
    const { erp, servico } = fakeCatalogo();
    erp.alternativos.mockResolvedValue([665]);
    erp.codtabDoCliente.mockImplementation(async (c?: number) => (c === 1 ? 3 : 7));

    await servico.findSimilares({ codprod: 413, codemp: 1, codparc: 1 });
    await servico.findSimilares({ codprod: 413, codemp: 1, codparc: 2 });
    expect(erp.precosDoCliente.mock.calls.map((c) => c[0])).toEqual([3, 7]);

    erp.codtabDoCliente.mockClear();
    erp.precosDoCliente.mockClear();
    const r = await servico.findSimilares({ codprod: 413, codemp: 1, semPreco: true });
    expect(erp.codtabDoCliente).not.toHaveBeenCalled();
    expect(erp.precosDoCliente).not.toHaveBeenCalled();
    expect(r.produtos[0].preco).toBeNull();
  });

  it('esconderCentavo tira o produto de 1 centavo, mas a lista em cache continua completa', async () => {
    const { erp, servico } = fakeCatalogo();
    erp.alternativos.mockResolvedValue([1, 2]);
    erp.precosDoCliente.mockImplementation(async () => new Map([[1, 0.01], [2, 50]]));

    const empresa = await servico.findSimilares({ codprod: 5, codemp: 1, esconderCentavo: true });
    expect(empresa.produtos.map((p) => p.codprod)).toEqual([2]);
    const vendedor = await servico.findSimilares({ codprod: 5, codemp: 1 });
    expect(vendedor.produtos.map((p) => p.codprod)).toEqual([1, 2]);
  });

  it('coalesce o CODTAB de chamadas simultâneas', async () => {
    const { erp, servico } = fakeCatalogo();
    erp.alternativos.mockResolvedValue([665]);
    await Promise.all([
      servico.findOne({ codprod: 413, codemp: 1, codparc: 121 }),
      servico.findSimilares({ codprod: 413, codemp: 1, codparc: 121 }),
    ]);
    expect(erp.codtabDoCliente).toHaveBeenCalledTimes(1);
  });

  it('expira o CODTAB em 5 min e a lista de similares e as unidades em 30 min', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-18T10:00:00Z') });
    const { erp, servico } = fakeCatalogo();
    erp.alternativos.mockResolvedValue([665]);
    await servico.findSimilares({ codprod: 413, codemp: 1, codparc: 121 });

    jest.setSystemTime(new Date('2026-12-18T10:06:00Z'));
    await servico.findSimilares({ codprod: 413, codemp: 1, codparc: 121 });
    expect(erp.codtabDoCliente).toHaveBeenCalledTimes(2);
    expect(erp.alternativos).toHaveBeenCalledTimes(1);

    jest.setSystemTime(new Date('2026-12-18T10:31:00Z'));
    await servico.findSimilares({ codprod: 413, codemp: 1, codparc: 121 });
    expect(erp.alternativos).toHaveBeenCalledTimes(2);
    expect(erp.unidades).toHaveBeenCalledTimes(2);
  });

  it('falha do ERP não entra em cache; timeout do Gateway vira 504 amigável', async () => {
    const { erp, servico } = fakeCatalogo();
    erp.alternativos
      .mockRejectedValueOnce(new GatewayError(0, 'SEM_RESPOSTA', null, 'Gateway não respondeu'))
      .mockResolvedValueOnce([665]);

    await expect(servico.findSimilares({ codprod: 413, codemp: 1 })).rejects.toBeInstanceOf(
      GatewayTimeoutException,
    );
    const r = await servico.findSimilares({ codprod: 413, codemp: 1 });
    expect(r.produtos).toHaveLength(1);
    expect(erp.alternativos).toHaveBeenCalledTimes(2);
  });
});

describe('ProductService.search (Gateway + espelho)', () => {
  it('vitrine sem termo: espelho por CODPROD, cursor e preço/saldo ao vivo', async () => {
    const { busca, erp, servico } = fakeCatalogo();
    busca.vitrine.mockResolvedValue([produtoEspelho({ codprod: 7 }), produtoEspelho({ codprod: 9 })]);

    const r = await servico.search({ codemp: 1, limit: 2, depoisDe: 5 });
    expect(busca.vitrine).toHaveBeenCalledWith({ grupoDe: undefined, grupoAte: undefined, depoisDe: 5 }, 2);
    expect(r.proximo).toBe(9);
    expect(r.codtab).toBe(0);
    expect(erp.precosDoCliente).toHaveBeenCalledWith(0, [7, 9]);
    expect(erp.disponivel).toHaveBeenCalledWith([7, 9], 1, null);
    expect(r.produtos[0]).toMatchObject({ codprod: 7, preco: 10, disponivel: 5, imagem: null });
  });

  it('código exato vem no topo; no PDV (estrito) volta só ele, sem similares', async () => {
    const { busca, erp, servico } = fakeCatalogo();
    busca.exatos.mockResolvedValue([produtoEspelho({ codprod: 876 })]);

    const pdv = await servico.search({ termo: '876', codemp: 1, estrito: true });
    expect(pdv.produtos.map((p) => p.codprod)).toEqual([876]);
    expect(busca.porPalavras).not.toHaveBeenCalled();
    expect(erp.similaresDe).not.toHaveBeenCalled();

    busca.porPalavras.mockResolvedValue([produtoEspelho({ codprod: 71281 })]);
    busca.codigosQueBatem.mockResolvedValue([876]);
    erp.similaresDe.mockResolvedValue([71281]);
    const loja = await servico.search({ termo: '876', codemp: 1, limit: 40 });
    expect(loja.produtos.map((p) => p.codprod)).toEqual([876, 71281]);
    expect(erp.similaresDe).toHaveBeenCalledWith([876]);
    expect(busca.porPalavras).toHaveBeenCalledWith(
      '876',
      { marcas: new Set(), similares: [71281] },
      { grupoDe: undefined, grupoAte: undefined, depoisDe: undefined },
      39,
    );
  });

  it('busca só com texto não procura similares; estrito passa as marcas', async () => {
    const { busca, erp, servico } = fakeCatalogo();
    busca.marcasEntre.mockResolvedValue(new Set(['CONTACT']));

    await servico.search({ termo: 'fio vermelho contact', codemp: 1, estrito: true });
    expect(erp.similaresDe).not.toHaveBeenCalled();
    expect(busca.marcasEntre).toHaveBeenCalledWith(['FIO', 'VERMELHO', 'CONTACT']);
    expect(busca.porPalavras.mock.calls[0][1]).toEqual({
      marcas: new Set(['CONTACT']),
      similares: [],
    });
  });

  it('categoria filtra pela faixa da subárvore (GRAU 2 → + 10^5 − 1)', async () => {
    const { busca, erp, servico } = fakeCatalogo();
    erp.grupo.mockResolvedValue({
      codgrupoprod: 10500000,
      descrgrupoprod: 'ELETRICA',
      codgrupai: 10000000,
      grau: 2,
      analitico: 'N',
    });
    await servico.search({ codemp: 1, codgrupoprod: 10500000 });
    expect(busca.vitrine).toHaveBeenCalledWith(
      { grupoDe: 10500000, grupoAte: 10599999, depoisDe: undefined },
      40,
    );

    erp.grupo.mockResolvedValue(null as never);
    const vazio = await servico.search({ codemp: 1, codgrupoprod: 1 });
    expect(vazio.produtos).toEqual([]);
  });

  it('promoção não tem fonte no ERP padrão: página de ofertas vazia', async () => {
    const { busca, servico } = fakeCatalogo();
    const r = await servico.search({ codemp: 1, promocao: true });
    expect(r.produtos).toEqual([]);
    expect(r.proximo).toBeNull();
    expect(busca.vitrine).not.toHaveBeenCalled();
    expect((await servico.promocoes({ codprods: [1], codemp: 1, codparc: 121 })).produtos).toEqual([]);
  });

  it('esconde o produto de 1 centavo da conta de empresa e não devolve preço zero', async () => {
    const { busca, erp, servico } = fakeCatalogo();
    busca.vitrine.mockResolvedValue([
      produtoEspelho({ codprod: 1 }),
      produtoEspelho({ codprod: 2 }),
      produtoEspelho({ codprod: 3 }),
    ]);
    erp.precosDoCliente.mockImplementation(async () => new Map([[1, 0.01], [2, 25]]));

    const r = await servico.search({ codemp: 1, esconderCentavo: true });
    expect(r.produtos.map((p) => [p.codprod, p.preco])).toEqual([
      [2, 25],
      [3, null],
    ]);
  });

  it('unidade alternativa sai com preço e saldo convertidos', async () => {
    const { busca, erp, servico } = fakeCatalogo();
    busca.vitrine.mockResolvedValue([produtoEspelho({ codprod: 413, codvol: 'PC' })]);
    erp.unidades.mockResolvedValue([
      { codprod: 413, codvol: 'PC', descrvol: 'PEÇA', fator: 1, multipvlr: 1 },
      { codprod: 413, codvol: 'CX', descrvol: 'CAIXA', fator: 10, multipvlr: 1 },
    ]);
    erp.precosDoCliente.mockImplementation(async () => new Map([[413, 5.7931]]));
    erp.disponivel.mockImplementation(async () => new Map([[413, 393]]));

    const [p] = (await servico.search({ codemp: 1 })).produtos;
    expect(p.unidades).toEqual([
      expect.objectContaining({ codvol: 'PC', preco: 5.79, disponivel: 393, padrao: true }),
      expect.objectContaining({ codvol: 'CX', preco: 57.93, disponivel: 39, padrao: false }),
    ]);
  });
});

describe('ProductService.findOne (Gateway)', () => {
  it('detalhe do ERP, preço da tabela do cliente, saldo e estoque por local nos locais configurados', async () => {
    const { erp, config, servico } = fakeCatalogo();
    config.locaisVenda.mockResolvedValue([100]);
    erp.codtabDoCliente.mockResolvedValue(3);

    const r = await servico.findOne({ codprod: 876, codemp: 1, codparc: 121 });
    expect(erp.detalhe).toHaveBeenCalledWith(876);
    expect(erp.precosDoCliente).toHaveBeenCalledWith(3, [876]);
    expect(erp.disponivel).toHaveBeenCalledWith([876], 1, [100]);
    expect(erp.estoquePorLocal).toHaveBeenCalledWith(876, 1, [100]);
    expect(r).toMatchObject({
      codprod: 876,
      codtab: 3,
      ncm: '84212300',
      grupo: { codigo: 10, descricao: 'FILTROS' },
      dimensoes: { altura_mm: 95, peso_bruto_kg: 0.42 },
    });
  });

  it('produto inexistente ou de 1 centavo para empresa: 404', async () => {
    const { erp, servico } = fakeCatalogo();
    erp.detalhe.mockResolvedValueOnce(null as never);
    await expect(servico.findOne({ codprod: 1, codemp: 1 })).rejects.toBeInstanceOf(NotFoundException);

    erp.precosDoCliente.mockImplementation(async () => new Map([[1, 0.01]]));
    await expect(
      servico.findOne({ codprod: 1, codemp: 1, esconderCentavo: true }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
