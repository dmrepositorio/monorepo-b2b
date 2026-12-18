import { BadRequestException, Logger } from '@nestjs/common';
import { PERMISSOES_KEY } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { CarrierController, FreteErpController } from './carrier.controller';
import { ACREUNA, GO, GOIANIA, JATAI, SANTA_HELENA, montar } from './testing/frete-fixtures';

describe('FreteService.opcoes (GET /carriers/opcoes)', () => {
  it('uma opção por transportadora com rota para a cidade, no formato do app', async () => {
    const { svc, erp } = montar({ preferencial: 510 });
    const r = await svc.opcoes(121, 2000);
    expect(r).toEqual([
      {
        codparc: 500,
        nome: 'AGUIA TRANSPORTES LTDA',
        descricao: 'Prazo: 1 dia',
        tipo: null,
        vlrfrete: 36,
        cif_fob: 'F',
        minimo_cif: 0,
        padrao: false,
        nucfr: 4,
        prazo: '1 dia',
        calculo: 'tabela 4, cidade 1 → cidade 258: 1.8% de 2000 = 36 (mínimo 17) → 36',
        origem: 'sankhya',
      },
      expect.objectContaining({ codparc: 510, vlrfrete: 40, padrao: true, nucfr: 51 }),
    ]);
    // Origem: empresa padrão; destino: cliente 121 na cidade 258.
    expect(erp.rotasPara).toHaveBeenCalledWith(
      { codparc: 0, codcid: GOIANIA, coduf: GO },
      { codparc: 121, codcid: SANTA_HELENA, coduf: GO },
    );
  });

  it('o mínimo vale para nota pequena', async () => {
    const { svc } = montar();
    const r = await svc.opcoes(121, 100);
    expect(r.map((o) => [o.codparc, o.vlrfrete])).toEqual([
      [500, 17],
      [510, 23],
    ]);
  });

  it('cidade escolhida: fórmula do ERP e rota com fórmula não suportada fica de fora com aviso', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { svc, erp } = montar();
    const r = await svc.opcoes(121, 5000, ACREUNA);
    expect(r.map((o) => [o.codparc, o.vlrfrete])).toEqual([[500, 70]]);
    expect(erp.rotasPara.mock.calls[0][1]).toEqual({ codparc: 121, codcid: ACREUNA, coduf: GO });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('tabela 8 ignorada'));
    warn.mockRestore();
  });

  it('IF por valor da nota', async () => {
    const { svc } = montar();
    expect((await svc.opcoes(121, 150, JATAI))[0].vlrfrete).toBe(28.87);
    expect((await svc.opcoes(121, 250, JATAI))[0].vlrfrete).toBe(32);
  });

  it('usa a cidade de entrega do complemento do parceiro, como o ERP', async () => {
    const { svc, erp } = montar({ cidadeEntrega: JATAI });
    await svc.opcoes(121, 100);
    expect(erp.rotasPara.mock.calls[0][1]).toEqual({ codparc: 121, codcid: JATAI, coduf: GO });
  });

  it('recusa cidade de outra UF e cliente sem cidade não tem opção', async () => {
    const { svc, entrega } = montar();
    await expect(svc.opcoes(121, 100, 9999)).rejects.toBeInstanceOf(BadRequestException);
    entrega.ufDoParceiro.mockResolvedValueOnce(null as any);
    expect(await svc.opcoes(121, 100)).toEqual([]);
  });

  it('as opções exigem a permissão de criar pedido', () => {
    expect(Reflect.getMetadata(PERMISSOES_KEY, CarrierController)).toEqual([PERMISSOES.PEDIDOS_CRIAR]);
  });
});

describe('FreteService.faixasOffline (GET /sync/frete)', () => {
  it('mantém o formato e leva só os trechos de valor fixo', async () => {
    const { svc } = montar();
    expect(await svc.faixasOffline()).toEqual({
      minimo_nota: 0,
      itens: [
        // Acreuna: tabela 4 (fórmula da Social) → mínimo até 1428,57; a 8 tem fórmula não suportada.
        { codcid: ACREUNA, valor_de: 0, valor_ate: 1428.57, frete: 20 },
        // Jataí: IF(VLRNOTA<=200, 28.87, 32) vira duas faixas.
        { codcid: JATAI, valor_de: 0, valor_ate: 200, frete: 28.87 },
        { codcid: JATAI, valor_de: 200, valor_ate: null, frete: 32 },
        // Santa Helena: a tabela de menor mínimo (4: 17 até 944,44).
        { codcid: SANTA_HELENA, valor_de: 0, valor_ate: 944.44, frete: 17 },
      ],
    });
  });

  it('sem empresa de origem: vazio', async () => {
    const { svc, erp } = montar();
    erp.origemEmpresa.mockResolvedValueOnce(null as any);
    expect(await svc.faixasOffline()).toEqual({ minimo_nota: 0, itens: [] });
  });
});

describe('FreteService.tabelasErp (GET /carriers/tabelas-erp)', () => {
  it('lista tabelas, transportadoras e rotas do ERP', async () => {
    const { svc } = montar();
    const r = await svc.tabelasErp();
    const t4 = r.tabelas.find((t) => t.nucfr === 4)!;
    expect(t4.transportadoras).toEqual([{ codparc: 500, nome: 'AGUIA TRANSPORTES LTDA ', ativo: true }]);
    expect(t4.rotas[0]).toEqual(
      expect.objectContaining({
        codciddest: SANTA_HELENA,
        cidade_destino: 'CID 258',
        percentual: 1.8,
        vlrmin: 17,
        prazo: '1 dia',
        obrigatorio: true,
      }),
    );
  });

  it('é só leitura e exige a permissão de configurações do painel', () => {
    expect(Reflect.getMetadata(PERMISSOES_KEY, FreteErpController)).toEqual([
      PERMISSOES.ADMIN_CONFIG_GERENCIAR,
    ]);
    const metodos = Object.getOwnPropertyNames(FreteErpController.prototype).filter((m) => m !== 'constructor');
    expect(metodos).toEqual(['listar']);
  });
});
