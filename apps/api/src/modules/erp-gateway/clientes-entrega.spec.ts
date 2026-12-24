import { GatewayError } from './gateway.client';
import { ClientesEntregaService, creditoDe, situacaoDe } from './clientes-entrega.service';

type Resposta = (c: any) => any;

function montar(respostas: Record<string, Resposta> = {}) {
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
    faixa: jest.fn(async (c: any) => {
      const r = responder(c);
      return { linhas: Array.isArray(r) ? r : r ? [r] : [], temMais: false };
    }),
  };
  const ds = { incluir: jest.fn(async () => ({})) };
  const svc = new ClientesEntregaService(lr as any, ds as any);
  return { svc, lr, ds, chamadas };
}

describe('situacaoDe', () => {
  it('inativo pesa mais que bloqueado', () => {
    expect(situacaoDe('N', 'S')).toBe('INATIVO');
    expect(situacaoDe('S', 'S')).toBe('BLOQUEADO');
    expect(situacaoDe('S', 'N')).toBe('NORMAL');
    expect(situacaoDe('S', null)).toBe('NORMAL');
  });
});

describe('creditoDe', () => {
  it('crédito só quando o saldo é a favor do cliente e não há os dois lados', () => {
    expect(creditoDe([{ recdesp: -1, valor: 150 }])).toBe(150);
    expect(creditoDe([{ recdesp: -1, valor: 100 }, { recdesp: -1, valor: 20.5 }])).toBe(120.5);
    expect(creditoDe([{ recdesp: 1, valor: 100 }])).toBe(0);
    expect(creditoDe([{ recdesp: 1, valor: 10 }, { recdesp: -1, valor: 100 }])).toBe(0);
    expect(creditoDe([])).toBe(0);
  });
});

describe('ClientesEntregaService.situacao', () => {
  const parceiro = (extra: any = {}) => ({
    CODPARC: '172',
    ATIVO: 'S',
    BLOQUEAR: 'S',
    MOTBLOQ: ' Inatividade de compra ',
    Cidade_NOMECID: 'Aparecida de Goiania',
    Cidade_UnidadeFederativa_UF: 'GO',
    ...extra,
  });

  it('bloqueado com motivo, cidade–UF e crédito dos títulos do tipo do parâmetro', async () => {
    const { svc, chamadas } = montar({
      Parceiro: () => parceiro(),
      ParametroSistema: () => ({ CHAVE: 'TIPTITCREDCLI', INTEIRO: '7' }),
      Financeiro: () => [{ RECDESP: '-1', VLRDESDOB: '80.10' }, { RECDESP: '-1', VLRDESDOB: '19.9' }],
    });
    expect(await svc.situacao(172)).toEqual({
      cidade_uf: 'Aparecida de Goiania – GO',
      situacao: 'BLOQUEADO',
      motivo: 'Inatividade de compra',
      credito: 100,
    });
    const fin = chamadas.find((c) => c.entidade === 'Financeiro');
    expect(fin.parametros).toEqual([
      { valor: 172, tipo: 'I' },
      { valor: 7, tipo: 'I' },
    ]);
    expect(fin.expressao).not.toMatch(/AD_/);
  });

  it('integração sem acesso ao Financeiro: crédito nulo, e o cliente ainda pode ser atendido', async () => {
    const { svc } = montar({
      Parceiro: () => parceiro({ BLOQUEAR: 'N' }),
      ParametroSistema: () => ({ CHAVE: 'TIPTITCREDCLI', INTEIRO: '7' }),
      Financeiro: () => {
        throw new GatewayError(200, 'LOAD_RECORDS', 'Não autorizado', 'loadRecords Financeiro: Não autorizado');
      },
    });
    expect(await svc.situacao(172)).toMatchObject({ situacao: 'NORMAL', credito: null });
  });

  it('normal não mostra motivo; sem parâmetro de crédito, crédito 0 sem ler o financeiro', async () => {
    const { svc, chamadas } = montar({ Parceiro: () => parceiro({ BLOQUEAR: 'N' }) });
    expect(await svc.situacao(172)).toMatchObject({ situacao: 'NORMAL', motivo: null, credito: 0 });
    expect(chamadas.some((c) => c.entidade === 'Financeiro')).toBe(false);
  });

  it('parâmetro de crédito lido uma vez', async () => {
    const { svc, chamadas } = montar({
      Parceiro: () => parceiro(),
      ParametroSistema: () => ({ INTEIRO: '7' }),
    });
    await svc.situacao(172);
    await svc.situacao(172);
    expect(chamadas.filter((c) => c.entidade === 'ParametroSistema')).toHaveLength(1);
  });

  it('cliente inexistente: null', async () => {
    const { svc } = montar();
    expect(await svc.situacao(1)).toBeNull();
  });
});

describe('ClientesEntregaService cidades e UF', () => {
  it('UF do parceiro pela cidade', async () => {
    const { svc } = montar({
      Parceiro: () => ({ CODCID: '22', Cidade_UnidadeFederativa_UF: 'GO', Cidade_UnidadeFederativa_CODUF: '4' }),
    });
    expect(await svc.ufDoParceiro(172)).toEqual({ codcid: 22, coduf: 4, uf: 'GO' });
  });

  it('cidades da UF guardadas: segunda chamada não vai ao ERP', async () => {
    const { svc, lr } = montar({ Cidade: () => [{ CODCID: '1', NOMECID: 'Goiania' }] });
    expect(await svc.cidadesDaUf(4)).toEqual([{ codcid: 1, nome: 'Goiania' }]);
    await svc.cidadesDaUf(4);
    expect(lr.faixa).toHaveBeenCalledTimes(1);
  });
});

describe('ClientesEntregaService endereços', () => {
  const contato = {
    CODPARC: '466768',
    CODCONTATO: '2',
    NOMECONTATO: 'ENTREGA',
    CEP: '74453400',
    CODEND: '434824',
    NUMEND: '182',
    COMPLEMENTO: null,
    CODBAI: '88',
    CODCID: '1',
    CNPJ: null,
    CPF: '56600887168',
    Endereco_NOMEEND: 'Rua Sao Patricio',
    Bairro_NOMEBAI: 'VILA JOAO VAZ',
    Cidade_NOMECID: 'Goiania',
    Cidade_UnidadeFederativa_UF: 'GO',
  };

  it('contatos com endereço no formato do caminho antigo', async () => {
    const { svc, chamadas } = montar({ Contato: () => [contato] });
    expect(await svc.enderecos(466768)).toEqual([
      {
        codcontato: 2,
        descricao: 'ENTREGA',
        cep: '74453400',
        codend: 434824,
        logradouro: 'Rua Sao Patricio',
        numero: '182',
        complemento: null,
        codbai: 88,
        bairro: 'VILA JOAO VAZ',
        codcid: 1,
        cidade: 'Goiania',
        uf: 'GO',
        cnpj: null,
        cpf: '56600887168',
      },
    ]);
    expect(chamadas[0].parametros).toEqual([{ valor: 466768, tipo: 'I' }]);
  });

  it('filtro por contato vira parâmetro', async () => {
    const { svc, chamadas } = montar({ Contato: () => [contato] });
    await svc.enderecos(466768, 2);
    expect(chamadas[0].expressao).toContain('this.CODCONTATO = ?');
    expect(chamadas[0].parametros[1]).toEqual({ valor: 2, tipo: 'I' });
  });

  it('inclui o contato e devolve o código lido de volta', async () => {
    const { svc, ds, chamadas } = montar({ Contato: () => ({ CODCONTATO: '3' }) });
    const cod = await svc.incluirEndereco(35612, {
      nome: 'ENTREGA TESTE',
      cep: '74805100',
      codend: 2150,
      numero: '70',
      complemento: null,
      codbai: 5,
      codcid: 1,
      documento: { CNPJ: '81883676000172' },
    });
    expect(cod).toBe(3);
    expect(ds.incluir).toHaveBeenCalledWith('Contato', {
      CODPARC: 35612,
      NOMECONTATO: 'ENTREGA TESTE',
      CEP: '74805100',
      CODEND: 2150,
      NUMEND: '70',
      CODBAI: 5,
      CODCID: 1,
      ATIVO: 'S',
      CNPJ: '81883676000172',
    });
    expect(chamadas[0].ordem).toBe('this.CODCONTATO DESC');
  });

  it('gravou mas não achou: erro', async () => {
    const { svc } = montar();
    await expect(
      svc.incluirEndereco(1, {
        nome: 'X',
        cep: '1',
        codend: 1,
        numero: '1',
        complemento: null,
        codbai: 1,
        codcid: 1,
        documento: {},
      }),
    ).rejects.toThrow('não encontrado');
  });
});
