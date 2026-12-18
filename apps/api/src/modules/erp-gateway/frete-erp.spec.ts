import { FRETE_VALIDADE_MS, FreteErpService, paraRota } from './frete-erp.service';

function montar() {
  const lr = {
    faixa: jest.fn(async (c: any) => ({ linhas: linhasDe(c.entidade), temMais: false })),
    primeiro: jest.fn(async (c: any) => linhasDe(c.entidade)[0] ?? null),
  };
  const svc = new FreteErpService(lr as any);
  let agora = 1_000_000;
  svc.agora = () => agora;
  return { svc, lr, passar: (ms: number) => (agora += ms) };
}

function linhasDe(entidade: string): Record<string, string | null>[] {
  switch (entidade) {
    case 'TabelaCalculoFrete':
      return [{ NUCFR: '4', DESCRCALCFRET: 'AGUIA TRANSPORTES', OBSERVACAO: null, CRITERIORATFRETE: null, SERVICOECT: null }];
    case 'TransportadoraCalculoFrete':
      return [{ NUCFR: '4', CODPARC: '500' }, { NUCFR: '4', CODPARC: '501' }];
    case 'Parceiro':
      return [
        { CODPARC: '500', NOMEPARC: 'AGUIA ', ATIVO: 'S', CODCID: '258', Cidade_UF: '4', ComplementoParc_CODCIDENTREGA: null, ComplementoParc_CODPARCTRANSP: '500' },
        { CODPARC: '501', NOMEPARC: 'VELHA', ATIVO: 'N' },
      ];
    case 'RegiaoCalculoFrete':
      return [{ NUCFR: '18', CODREG: '1', NOMEREG: '3' }];
    case 'CidadeRegiaoFrete':
      return [];
    case 'RotaCalculoFrete':
      return [
        {
          NUCFR: '4', CODEVENTO: '1', UFORIG: '0', UFDEST: '0', CODCIDORIG: '1', CODCIDDEST: '258',
          CODPARCORIG: '0', CODPARCDEST: '0', CODREGORIG: '0', CODREGDEST: '0', OBRIGATORIO: 'S',
          DISTANCIA: '209.16', VIA: 'Rodoviário', FORMULA: null, UNIDTEMPO: 'DI', VALOR: null,
          PERCENTUAL: '1.8', VLRMIN: '17', TEMPO: '1', EventoVeiculo_DESCREVENTO: 'Frete',
        },
      ];
    case 'Empresa':
      return [{ CODEMP: '1', CODCID: '1', Cidade_UF: '4' }];
    default:
      return [];
  }
}

describe('FreteErpService', () => {
  it('lê o cadastro só por loadRecords de entidades nativas, sem AD_*', async () => {
    const { svc, lr } = montar();
    const c = await svc.cadastro();
    expect(c.tabelas).toEqual([
      { nucfr: 4, descricao: 'AGUIA TRANSPORTES', observacao: null, criterio_rateio: null, servico_correios: null },
    ]);
    expect(c.transportadoras).toEqual([
      { nucfr: 4, codparc: 500, nome: 'AGUIA', ativo: true },
      { nucfr: 4, codparc: 501, nome: 'VELHA', ativo: false },
    ]);
    expect(c.regioes).toEqual([{ nucfr: 18, codreg: 1, nome: '3' }]);
    const entidades = lr.faixa.mock.calls.map((x: any[]) => x[0].entidade).sort();
    expect(entidades).toEqual([
      'CidadeRegiaoFrete',
      'Parceiro',
      'RegiaoCalculoFrete',
      'TabelaCalculoFrete',
      'TransportadoraCalculoFrete',
    ]);
    for (const [consulta] of lr.faixa.mock.calls as any[]) {
      expect(JSON.stringify(consulta)).not.toMatch(/AD_|_SOCIAL/i);
    }
  });

  it('guarda por 10 minutos e não guarda erro', async () => {
    const { svc, lr, passar } = montar();
    lr.faixa.mockRejectedValueOnce(new Error('Gateway fora'));
    await expect(svc.rotas()).rejects.toThrow('Gateway fora');
    const r = await svc.rotas();
    expect(r).toHaveLength(1);
    await svc.rotas();
    expect(lr.faixa).toHaveBeenCalledTimes(2);
    passar(FRETE_VALIDADE_MS + 1);
    await svc.rotas();
    expect(lr.faixa).toHaveBeenCalledTimes(3);
  });

  it('leituras ao mesmo tempo compartilham a mesma consulta', async () => {
    const { svc, lr } = montar();
    await Promise.all([svc.rotas(), svc.rotas(), svc.rotas()]);
    expect(lr.faixa).toHaveBeenCalledTimes(1);
  });

  it('rotas do destino com o filtro da simulação do ERP, sempre por parâmetro', async () => {
    const { svc, lr } = montar();
    await svc.rotasPara({ codparc: 0, codcid: 1, coduf: 4 }, { codparc: 121, codcid: 258, coduf: 4 });
    const c = lr.faixa.mock.calls[0][0];
    expect(c.expressao).toContain('this.CODCIDDEST IN (0, ?)');
    expect(c.expressao).toContain('SELECT 1 FROM TGFCFC C');
    expect(c.parametros.map((p: any) => p.valor)).toEqual([121, 4, 258, 258, 0, 4, 1, 1]);
    expect(c.expressao).not.toMatch(/121|258/);
  });

  it('converte a rota: vazio vira 0, VALOR vazio fica null', () => {
    const r = paraRota(linhasDe('RotaCalculoFrete')[0]);
    expect(r).toEqual(
      expect.objectContaining({ nucfr: 4, codciddest: 258, valor: null, percentual: 1.8, vlrmin: 17, obrigatorio: true, descrevento: 'Frete' }),
    );
  });

  it('origem da empresa e destino do parceiro (cidade de entrega e transportadora preferencial)', async () => {
    const { svc } = montar();
    expect(await svc.origemEmpresa(1)).toEqual({ codparc: 0, codcid: 1, coduf: 4 });
    expect(await svc.destinoParceiro(500)).toEqual({ codparc: 500, codcid: 258, coduf: 4, codparctransp: 500 });
  });
});

describe('FreteErpService.ufsDasCidades', () => {
  it('lê em lotes só os códigos inteiros, e guarda', async () => {
    const lr = {
      faixa: jest.fn(async (c: any) => ({
        linhas: (c.expressao.match(/\d+/g) ?? []).map((n: string) => ({ CODCID: n, NOMECID: `C${n}`, UF: '4' })),
        temMais: false,
      })),
      primeiro: jest.fn(),
    };
    const svc = new FreteErpService(lr as any);
    const codcids = [...Array.from({ length: 450 }, (_, i) => i + 1), 1.5, -3, NaN];
    const r = await svc.ufsDasCidades(codcids);
    expect(r.size).toBe(450);
    expect(r.get(258)).toEqual({ uf: 4, nome: 'C258' });
    expect(lr.faixa).toHaveBeenCalledTimes(2);
    for (const [c] of lr.faixa.mock.calls as any[]) expect(c.expressao).toMatch(/^this\.CODCID IN \([\d,]+\)$/);
    await svc.ufsDasCidades([1, 2, 3]);
    expect(lr.faixa).toHaveBeenCalledTimes(2);
  });
});
