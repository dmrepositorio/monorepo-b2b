import { ContasErpService } from './contas-erp.service';
import type { ConsultaLR, LinhaLR } from './load-records.service';

/** loadRecords falso: responde por entidade e guarda as consultas. */
function fakeLr(respostas: Record<string, (c: ConsultaLR) => LinhaLR | null | LinhaLR[]>) {
  const consultas: ConsultaLR[] = [];
  const ler = (c: ConsultaLR) => {
    consultas.push(c);
    const r = respostas[c.entidade]?.(c) ?? null;
    return Array.isArray(r) ? r : r ? [r] : [];
  };
  return {
    consultas,
    primeiro: jest.fn(async (c: ConsultaLR) => ler(c)[0] ?? null),
    pagina: jest.fn(async (c: ConsultaLR) => ({ linhas: ler(c), temMais: false })),
  };
}

const VENDEDOR: LinhaLR = { CODVEND: '9', CODEMP: '1', CODUSU: '167' };
const USUARIO: LinhaLR = {
  CODUSU: '167',
  NOMEUSU: 'ALMIRSON',
  NOMEUSUCPLT: 'ALMIRSON SILVA',
  EMAIL: 'almirson@exemplo.test',
  CODCENCUSPAD: '1302009',
};
const EMPRESA: LinhaLR = {
  CODEMP: '1',
  NOMEFANTASIA: 'SOCIAL DISTRIBUIDORA',
  RAZAOSOCIAL: 'SOCIAL DISTRIBUIDORA LTDA',
  CGC: '01784496000102',
};
const CENTRO: LinhaLR = { CODCENCUS: '1302009', CODCENCUSPAI: '1302000', DESCRCENCUS: 'VENDAS' };

describe('ContasErpService', () => {
  it('dados do vendedor: usuário do cadastro do vendedor, empresa dele e centro de resultado', async () => {
    const lr = fakeLr({
      Vendedor: () => VENDEDOR,
      Usuario: () => USUARIO,
      Empresa: () => EMPRESA,
      CentroResultado: () => CENTRO,
    });
    const r = await new ContasErpService(lr as any).dadosDoVendedor(9);

    expect(r).toEqual({
      codusu: 167,
      nomeusu: 'ALMIRSON',
      nomeusucplt: 'ALMIRSON SILVA',
      email: 'almirson@exemplo.test',
      codemp: 1,
      nomefantasia: 'SOCIAL DISTRIBUIDORA',
      razaosocial: 'SOCIAL DISTRIBUIDORA LTDA',
      cgc: '01784496000102',
      codcencus: 1302009,
      codcencuspai: 1302000,
      descrcencus: 'VENDAS',
    });
    const porEntidade = Object.fromEntries(lr.consultas.map((c) => [c.entidade, c]));
    expect(porEntidade.Vendedor.parametros).toEqual([{ valor: 9, tipo: 'I' }]);
    expect(porEntidade.Usuario.expressao).toBe('this.CODUSU = ?');
    expect(porEntidade.Usuario.parametros).toEqual([{ valor: 167, tipo: 'I' }]);
    expect(porEntidade.Empresa.parametros).toEqual([{ valor: 1, tipo: 'I' }]);
    expect(porEntidade.CentroResultado.parametros).toEqual([{ valor: 1302009, tipo: 'I' }]);
    // Só campos nativos, nada da Social.
    for (const c of lr.consultas) expect(`${c.campos} ${c.expressao}`).not.toMatch(/\bAD_|\bFC_|_SOCIAL\b/);
  });

  it('vendedor sem usuário ainda traz a empresa (o login precisa do CNPJ dela)', async () => {
    const lr = fakeLr({
      Vendedor: () => ({ ...VENDEDOR, CODUSU: null }),
      Empresa: () => EMPRESA,
    });
    const r = await new ContasErpService(lr as any).dadosDoVendedor(9);

    expect(r).toMatchObject({ codusu: null, nomeusu: null, cgc: '01784496000102', codcencus: null });
    expect(lr.consultas.map((c) => c.entidade)).toEqual(['Vendedor', 'Empresa']);
  });

  it('vendedor inexistente ou código inválido: null', async () => {
    const lr = fakeLr({});
    const svc = new ContasErpService(lr as any);
    expect(await svc.dadosDoVendedor(404)).toBeNull();
    expect(await svc.dadosDoVendedor(0)).toBeNull();
    expect(await svc.dadosDoVendedor(1.5)).toBeNull();
    expect(lr.consultas).toHaveLength(1);
  });

  it('vínculo antigo: usuário pelo nome (sem caixa) e a empresa do vínculo', async () => {
    const lr = fakeLr({ Usuario: () => USUARIO, Empresa: () => EMPRESA, CentroResultado: () => CENTRO });
    const r = await new ContasErpService(lr as any).dadosDoUsuario(' almirson ', 1);

    expect(r).toMatchObject({ codusu: 167, codemp: 1, cgc: '01784496000102' });
    const usu = lr.consultas.find((c) => c.entidade === 'Usuario')!;
    expect(usu.expressao).toBe('UPPER(this.NOMEUSU) = ?');
    expect(usu.parametros).toEqual([{ valor: 'ALMIRSON', tipo: 'S' }]);
  });

  it('vínculo antigo sem usuário no ERP: null', async () => {
    const lr = fakeLr({ Empresa: () => EMPRESA });
    expect(await new ContasErpService(lr as any).dadosDoUsuario('NINGUEM', 1)).toBeNull();
  });

  it('vendedor padrão: ativo, tipo vendedor antes de gerente, menor código', async () => {
    const lr = fakeLr({ Vendedor: () => ({ CODVEND: '75' }) });
    expect(await new ContasErpService(lr as any).vendedorPadrao()).toBe(75);
    const c = lr.consultas[0];
    expect(c.expressao).toBe(`this.ATIVO = 'S' AND this.TIPVEND IN ('S', 'G')`);
    expect(c.ordem).toBe(`CASE this.TIPVEND WHEN 'S' THEN 0 ELSE 1 END, this.CODVEND`);
  });

  it('sem vendedor padrão: null', async () => {
    expect(await new ContasErpService(fakeLr({}) as any).vendedorPadrao()).toBeNull();
  });

  it('cliente ativo pelo documento: só dígitos, por parâmetro, o com e-mail primeiro', async () => {
    const lr = fakeLr({
      Parceiro: () => ({ CODPARC: '121', CGC_CPF: '10266118000110', EMAIL: 'a@b.test', CODVEND: '9' }),
    });
    const p = await new ContasErpService(lr as any).clienteAtivoPorDocumento('10.266.118/0001-10');

    expect(p).toMatchObject({ codparc: 121, cgc_cpf: '10266118000110', codvend: 9 });
    const c = lr.consultas[0];
    expect(c.expressao).toBe(`TRIM(this.CGC_CPF) = ? AND this.ATIVO = 'S' AND this.CLIENTE = 'S'`);
    expect(c.parametros).toEqual([{ valor: '10266118000110', tipo: 'S' }]);
    expect(c.ordem).toMatch(/^CASE WHEN TRIM\(this\.EMAIL\) IS NOT NULL THEN 0 WHEN TRIM\(this\.EMAILNFE\)/);
  });

  it('documento vazio nem consulta', async () => {
    const lr = fakeLr({});
    expect(await new ContasErpService(lr as any).clienteAtivoPorDocumento('--')).toBeNull();
    expect(lr.consultas).toHaveLength(0);
  });

  it('e-mails dos contatos ativos, sem vazios', async () => {
    const lr = fakeLr({
      Contato: () => [
        { CODCONTATO: '1', EMAIL: ' loja@exemplo.test ' },
        { CODCONTATO: '2', EMAIL: null },
      ],
    });
    expect(await new ContasErpService(lr as any).emailsDeContato(121)).toEqual(['loja@exemplo.test']);
    const c = lr.consultas[0];
    expect(c.expressao).toContain(`this.ATIVO = 'S'`);
    expect(c.parametros).toEqual([{ valor: 121, tipo: 'I' }]);
  });
});
