import { ComercialErpService } from './comercial-erp.service';

type Resposta = (c: any) => any;

function montar(respostas: Record<string, Resposta> = {}, empresas: any[][] = []) {
  const chamadas: any[] = [];
  const responder = (c: any) => {
    chamadas.push(c);
    const f = respostas[c.entidade];
    return f ? f(c) : null;
  };
  const lr = {
    primeiro: jest.fn(async (c: any) => {
      const r = responder(c);
      return Array.isArray(r) ? (r[0] ?? null) : r;
    }),
    faixa: jest.fn(async (c: any, _inicio?: number, _quantidade?: number) => {
      const r = responder(c);
      return { linhas: Array.isArray(r) ? r : r ? [r] : [], temMais: false };
    }),
  };
  const gw = {
    paginar: jest.fn(async function* () {
      for (const p of empresas) yield p;
    }),
  };
  const svc = new ComercialErpService(gw as any, lr as any);
  return { svc, lr, gw, chamadas };
}

describe('ComercialErpService.negociacoesVigentes', () => {
  it('lê a versão vigente e ativa da TipoNegociacao e guarda por 10 minutos', async () => {
    const { svc, lr, chamadas } = montar({
      TipoNegociacao: () => [
        { CODTIPVENDA: '343', DESCRTIPVENDA: ' VENDA - 28/42 ', TAXAJURO: '3', TIPTAXA: 'U', TIPJURO: 'I', GRUPOAUTOR: 'V', DESCMAX: '7.5', VENDAMAX: '5000' },
        { CODTIPVENDA: '30', DESCRTIPVENDA: 'VENDA - 30/60/90', TAXAJURO: null, TIPTAXA: 'U', TIPJURO: 'O', GRUPOAUTOR: ' ', DESCMAX: null, VENDAMAX: '0' },
      ],
    });
    let agora = 1_000_000;
    svc.agora = () => agora;

    const r = await svc.negociacoesVigentes();
    expect(r).toEqual([
      { codtipvenda: 343, descricao: 'VENDA - 28/42', taxajuro: 3, tiptaxa: 'U', tipjuro: 'I', grupoautor: 'V', descmax: 7.5, vendamax: 5000 },
      // Grupo só com espaços é sem grupo; DESCMAX vazio e VENDAMAX 0 são sem limite.
      { codtipvenda: 30, descricao: 'VENDA - 30/60/90', taxajuro: 0, tiptaxa: 'U', tipjuro: 'O', grupoautor: null, descmax: null, vendamax: null },
    ]);
    expect(chamadas[0].campos).toBe(
      'CODTIPVENDA,DESCRTIPVENDA,TAXAJURO,TIPTAXA,TIPJURO,GRUPOAUTOR,DESCMAX,VENDAMAX',
    );
    expect(chamadas[0].expressao).toContain("this.ATIVO = 'S'");
    expect(chamadas[0].expressao).toContain('MAX(X.DHALTER)');
    // Só campos nativos.
    expect(chamadas[0].campos).not.toMatch(/AD_/);

    await svc.negociacoesVigentes();
    expect(lr.faixa).toHaveBeenCalledTimes(1);
    agora += 10 * 60_000 + 1;
    await svc.negociacoesVigentes();
    expect(lr.faixa).toHaveBeenCalledTimes(2);
  });

  it('duas leituras ao mesmo tempo viram uma só', async () => {
    const { svc, lr } = montar({ TipoNegociacao: () => [] });
    await Promise.all([svc.negociacoesVigentes(), svc.negociacoesVigentes()]);
    expect(lr.faixa).toHaveBeenCalledTimes(1);
  });
});

describe('ComercialErpService.empresas', () => {
  it('lê o REST /v1/empresas em ordem de código', async () => {
    const { svc, gw } = montar({}, [
      [
        { codigoEmpresa: 8, nomeFantasia: 'FILIAL TO', razaoSocial: 'SOCIAL TO', cnpjCpf: '01784496001095' },
        { codigoEmpresa: 1, nomeFantasia: ' MATRIZ ', razaoSocial: 'SOCIAL', cnpjCpf: '' },
      ],
    ]);
    expect(await svc.empresas()).toEqual([
      { codemp: 1, nomefantasia: 'MATRIZ', razaosocial: 'SOCIAL', cgc: null },
      { codemp: 8, nomefantasia: 'FILIAL TO', razaosocial: 'SOCIAL TO', cgc: '01784496001095' },
    ]);
    expect(gw.paginar).toHaveBeenCalledWith('/v1/empresas', 'empresas', {}, 50);
  });
});

describe('ComercialErpService.transportadoras', () => {
  const linhas = [
    { CODPARC: '13088', NOMEPARC: 'SOCIAL EXPRESSO', RAZAOSOCIAL: 'SOCIAL EXPRESSO', CGC_CPF: '04815422000176' },
    { CODPARC: '25739', NOMEPARC: 'BRASPRESS', RAZAOSOCIAL: 'BRASPRESS TRANSPORTES', CGC_CPF: '48740351001218' },
  ];

  it('lê Parceiro com TRANSPORTADORA = S e ativo, e busca em memória por todas as palavras', async () => {
    const { svc, lr, chamadas } = montar({ Parceiro: () => linhas });
    expect(await svc.buscarTransportadoras('expresso social', 30)).toEqual([
      { codparc: 13088, nomeparc: 'SOCIAL EXPRESSO', razaosocial: 'SOCIAL EXPRESSO', cgc_cpf: '04815422000176' },
    ]);
    expect(await svc.buscarTransportadoras('48740351', 30)).toHaveLength(1);
    expect(await svc.buscarTransportadoras('', 1)).toHaveLength(1);
    expect(chamadas[0].expressao).toBe(`this.TRANSPORTADORA = 'S' AND this.ATIVO = 'S'`);
    expect(lr.faixa).toHaveBeenCalledTimes(1);
  });
});

describe('ComercialErpService: dados do orçamento', () => {
  it('perfil pela entidade Perfil, com o CODTIPPARC do parceiro por parâmetro', async () => {
    const { svc, chamadas } = montar({
      Perfil: () => ({ CODTIPPARC: '12', DESCRTIPPARC: ' CENTRO AUTOMOTIVO ' }),
    });
    expect(await svc.perfilParceiro(121)).toBe('CENTRO AUTOMOTIVO');
    expect(chamadas[0].parametros).toEqual([{ valor: 121, tipo: 'I' }]);
    expect(await svc.perfilParceiro(0)).toBeNull();
  });

  it('vendedor: apelido e e-mail do vendedor, com o usuário ligado como reserva', async () => {
    const { svc } = montar({
      Vendedor: () => ({
        CODVEND: '9',
        APELIDO: null,
        EMAIL: null,
        Usuario_NOMEUSUCPLT: null,
        Usuario_NOMEUSU: 'ALMIRSON',
        Usuario_EMAIL: 'a@x.com',
      }),
    });
    expect(await svc.vendedor(9)).toEqual({ apelido: null, nome: 'ALMIRSON', email: 'a@x.com' });
  });

  it('produtos do orçamento em lotes, com a lista de inteiros no IN', async () => {
    const { svc, chamadas } = montar({
      Produto: (c: any) =>
        c.expressao.includes('876')
          ? [{ CODPROD: '876', DESCRPROD: 'SENSOR', COMPLDESC: null, REFERENCIA: 'BOF000TE144X', MARCA: 'BOSCH', CODVOL: 'PC' }]
          : [],
    });
    const r = await svc.produtosOrcamento([876, 876, -1, 1.5]);
    expect(r).toEqual([
      { codprod: 876, descrprod: 'SENSOR', compldesc: null, referencia: 'BOF000TE144X', marca: 'BOSCH', codvol: 'PC' },
    ]);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].expressao).toBe('this.CODPROD IN (876)');
    expect(await svc.produtosOrcamento([])).toEqual([]);
  });
});

describe('ComercialErpService: códigos de produto do agente', () => {
  it('codigosExatos compara o código limpo, sempre por parâmetro', async () => {
    const { svc, chamadas } = montar({ Produto: () => [{ CODPROD: '876' }] });
    expect(await svc.codigosExatos("F000-TE'144X", [876, 413])).toEqual([876]);
    const c = chamadas[0];
    expect(c.expressao).toContain('this.CODPROD IN (876,413)');
    expect(c.expressao).toContain('TGFPAP');
    expect(c.expressao).toContain('TGFBAR');
    // O código do usuário não vai colado na expressão.
    expect(c.expressao).not.toContain('F000');
    expect(c.parametros.every((p: any) => p.valor !== undefined)).toBe(true);
    expect(c.parametros[0]).toEqual({ valor: "F000TE'144X", tipo: 'S' });
  });

  it('codigosExatos aceita prefixo de marca e o CODPROD quando o código é número', async () => {
    const { svc, chamadas } = montar({ Produto: () => [] });
    await svc.codigosExatos('413', [413]);
    expect(chamadas[0].expressao).toContain('REGEXP_LIKE');
    expect(chamadas[0].expressao).toContain('this.CODPROD = ?');
    expect(chamadas[0].parametros).toContainEqual({ valor: '^[A-Z]{2,8}413$', tipo: 'S' });
    expect(chamadas[0].parametros).toContainEqual({ valor: 413, tipo: 'I' });
    expect(await svc.codigosExatos('', [413])).toEqual([]);
    expect(await svc.codigosExatos('ABC', [])).toEqual([]);
  });

  it('inativosComCodigo usa só o trecho antes do espaço e pede no máximo 3', async () => {
    const { svc, lr, chamadas } = montar({
      Produto: () => [{ CODPROD: '128152', REFERENCIA: 'SBB271JSTD' }],
    });
    expect(await svc.inativosComCodigo('SBB-271 STD')).toEqual([
      { codprod: 128152, referencia: 'SBB271JSTD' },
    ]);
    expect(chamadas[0].parametros[0]).toEqual({ valor: '%SBB271%', tipo: 'S' });
    expect(chamadas[0].expressao).toContain("NOT (this.ATIVO = 'S' AND this.USOPROD = 'R')");
    expect(lr.faixa.mock.calls[0][2]).toBe(3);
    expect(await svc.inativosComCodigo('AB1')).toEqual([]);
  });
});
