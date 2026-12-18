import { Injectable } from '@nestjs/common';
import type { ErpVendorData, Parceiro } from '../sankhya/sankhya.repository';
import { CAMPOS, paraParceiro } from './clientes-erp.service';
import { LinhaLR, LoadRecordsService } from './load-records.service';

const MAX_INT = 2_147_483_647;
const codigoValido = (n: number) => Number.isInteger(n) && n > 0 && n <= MAX_INT;
const inteiro = (v: string | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * O que o login e o cadastro de conta leem do ERP, pela API Gateway
 * (`loadRecords`, só campos nativos):
 *
 *  - dados do vendedor para o `usuario` do login: usuário do Sankhya
 *    (TSIUSU), empresa (TSIEMP) e centro de resultado (TSICUS);
 *  - o vendedor de atendimento padrão, para cliente sem vendedor;
 *  - o cliente ativo pelo CNPJ/CPF e os e-mails dos contatos dele.
 *
 * A gravação do e-mail do cliente fica no {@link ClientesGravacaoService}
 * (DatasetSP.save).
 */
@Injectable()
export class ContasErpService {
  constructor(private readonly lr: LoadRecordsService) {}

  /**
   * Usuário, empresa e centro de resultado do vendedor: o usuário é o do
   * cadastro do vendedor (TGFVEN.CODUSU) e a empresa a dele (TGFVEN.CODEMP).
   * Vendedor inexistente responde null.
   */
  async dadosDoVendedor(codvend: number): Promise<ErpVendorData | null> {
    if (!codigoValido(codvend)) return null;
    const v = await this.lr.primeiro({
      entidade: 'Vendedor',
      campos: 'CODVEND,CODEMP,CODUSU',
      expressao: 'this.CODVEND = ?',
      parametros: [{ valor: codvend, tipo: 'I' }],
      ordem: 'this.CODVEND',
    });
    if (!v) return null;
    const codusu = inteiro(v.CODUSU);
    const [u, e] = await Promise.all([
      codusu && codigoValido(codusu) ? this.usuario('this.CODUSU = ?', codusu, 'I') : null,
      this.empresa(inteiro(v.CODEMP)),
    ]);
    return this.montar(u, e);
  }

  /**
   * Como {@link dadosDoVendedor}, para o vínculo antigo por usuário do ERP:
   * o usuário pelo nome e a empresa do vínculo local.
   */
  async dadosDoUsuario(nomeusu: string, codemp: number): Promise<ErpVendorData | null> {
    const nome = nomeusu.trim().toUpperCase();
    if (!nome) return null;
    const [u, e] = await Promise.all([
      this.usuario('UPPER(this.NOMEUSU) = ?', nome, 'S'),
      this.empresa(codemp),
    ]);
    if (!u) return null;
    return this.montar(u, e);
  }

  /**
   * Vendedor de atendimento para cliente sem vendedor: o primeiro ativo do
   * tipo vendedor (TIPVEND 'S'), ou gerente ('G'), pelo código.
   */
  async vendedorPadrao(): Promise<number | null> {
    const l = await this.lr.primeiro({
      entidade: 'Vendedor',
      campos: 'CODVEND',
      expressao: `this.ATIVO = 'S' AND this.TIPVEND IN ('S', 'G')`,
      ordem: `CASE this.TIPVEND WHEN 'S' THEN 0 ELSE 1 END, this.CODVEND`,
    });
    return inteiro(l?.CODVEND ?? null);
  }

  /**
   * Cliente ativo pelo CNPJ/CPF (só dígitos). Havendo mais de um, vem o que
   * tem e-mail, depois o que tem e-mail de NF-e, depois o de menor código.
   */
  async clienteAtivoPorDocumento(documento: string): Promise<Parceiro | null> {
    const d = documento.replace(/\D/g, '');
    if (!d) return null;
    const l = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: CAMPOS,
      expressao: `TRIM(this.CGC_CPF) = ? AND this.ATIVO = 'S' AND this.CLIENTE = 'S'`,
      parametros: [{ valor: d, tipo: 'S' }],
      ordem:
        'CASE WHEN TRIM(this.EMAIL) IS NOT NULL THEN 0 ' +
        'WHEN TRIM(this.EMAILNFE) IS NOT NULL THEN 1 ELSE 2 END, this.CODPARC',
    });
    return l ? paraParceiro(l) : null;
  }

  /** E-mails dos contatos ativos do cliente (TGFCTT), na ordem do código do contato. */
  async emailsDeContato(codparc: number): Promise<string[]> {
    if (!codigoValido(codparc)) return [];
    const { linhas } = await this.lr.pagina(
      {
        entidade: 'Contato',
        campos: 'CODCONTATO,EMAIL',
        expressao: `this.CODPARC = ? AND this.ATIVO = 'S' AND TRIM(this.EMAIL) IS NOT NULL`,
        parametros: [{ valor: codparc, tipo: 'I' }],
        ordem: 'this.CODCONTATO',
      },
      0,
    );
    return linhas.map((l) => l.EMAIL?.trim() ?? '').filter((e) => e.length > 0);
  }

  private usuario(expressao: string, valor: string | number, tipo: 'S' | 'I') {
    return this.lr.primeiro({
      entidade: 'Usuario',
      campos: 'CODUSU,NOMEUSU,NOMEUSUCPLT,EMAIL,CODCENCUSPAD',
      expressao,
      parametros: [{ valor, tipo }],
      ordem: 'this.CODUSU',
    });
  }

  private async empresa(codemp: number | null) {
    if (!codemp || !codigoValido(codemp)) return null;
    return this.lr.primeiro({
      entidade: 'Empresa',
      campos: 'CODEMP,NOMEFANTASIA,RAZAOSOCIAL,CGC',
      expressao: 'this.CODEMP = ?',
      parametros: [{ valor: codemp, tipo: 'I' }],
      ordem: 'this.CODEMP',
    });
  }

  private async montar(u: LinhaLR | null, e: LinhaLR | null): Promise<ErpVendorData> {
    const codcencus = inteiro(u?.CODCENCUSPAD);
    const c =
      codcencus && codigoValido(codcencus)
        ? await this.lr.primeiro({
            entidade: 'CentroResultado',
            campos: 'CODCENCUS,CODCENCUSPAI,DESCRCENCUS',
            expressao: 'this.CODCENCUS = ?',
            parametros: [{ valor: codcencus, tipo: 'I' }],
            ordem: 'this.CODCENCUS',
          })
        : null;
    return {
      codusu: inteiro(u?.CODUSU),
      nomeusu: u?.NOMEUSU ?? null,
      nomeusucplt: u?.NOMEUSUCPLT ?? null,
      email: u?.EMAIL ?? null,
      codemp: inteiro(e?.CODEMP),
      nomefantasia: e?.NOMEFANTASIA ?? null,
      razaosocial: e?.RAZAOSOCIAL ?? null,
      cgc: e?.CGC ?? null,
      codcencus: inteiro(c?.CODCENCUS),
      codcencuspai: inteiro(c?.CODCENCUSPAI),
      descrcencus: c?.DESCRCENCUS ?? null,
    };
  }
}
