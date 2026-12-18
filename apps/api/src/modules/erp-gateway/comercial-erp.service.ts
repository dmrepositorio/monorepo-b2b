import { Injectable } from '@nestjs/common';
import { GatewayClient } from './gateway.client';
import { LinhaLR, LoadRecordsService } from './load-records.service';

/**
 * Leituras do ERP para negociação, frete, empresas, orçamento e o agente de
 * orçamento, pela API Gateway: REST `/v1/empresas` e `loadRecords` com campos
 * nativos (nada de AD_*, FC_*_SOCIAL nem views da Social).
 *
 * As listas que mudam pouco (negociações, transportadoras, empresas) ficam em
 * memória por alguns minutos: o `loadRecords` passa por uma fila única no
 * Gateway, e reler 500 negociações a cada tela travaria as outras leituras.
 */

/** Negociação vigente do ERP (TGFTPV, versão mais recente de cada código). */
export type NegociacaoErp = {
  codtipvenda: number;
  descricao: string;
  taxajuro: number;
  tiptaxa: string | null;
  tipjuro: string | null;
  /** GRUPOAUTOR (aba Características): sem grupo, vale para todo parceiro. */
  grupoautor: string | null;
  /** DESCMAX: % de desconto máximo da negociação (null se não preenchido). */
  descmax: number | null;
  /** VENDAMAX: valor máximo para venda (null se 0 ou vazio). */
  vendamax: number | null;
};

export type EmpresaErp = {
  codemp: number;
  nomefantasia: string | null;
  razaosocial: string | null;
  cgc: string | null;
};

export type TransportadoraErp = {
  codparc: number;
  nomeparc: string;
  razaosocial: string | null;
  cgc_cpf: string | null;
};

export type VendedorErp = { apelido: string | null; nome: string | null; email: string | null };

export type ProdutoOrcamentoErp = {
  codprod: number;
  descrprod: string | null;
  compldesc: string | null;
  referencia: string | null;
  marca: string | null;
  codvol: string | null;
};

const NEGOCIACOES_VALIDADE_MS = 10 * 60_000;
const TRANSPORTADORAS_VALIDADE_MS = 60 * 60_000;
const EMPRESAS_VALIDADE_MS = 60 * 60_000;
/** Teto de leitura das listas inteiras (são ~520 negociações e ~610 transportadoras). */
const MAX_LISTA = 5000;
/** Produtos por consulta: a lista de códigos vai no texto do IN. */
const PRODUTOS_POR_CONSULTA = 500;

/** Expressão da versão vigente e ativa da negociação. */
const TPV_VIGENTE = `this.ATIVO = 'S' AND this.DHALTER = (SELECT MAX(X.DHALTER) FROM TGFTPV X WHERE X.CODTIPVENDA = this.CODTIPVENDA)`;

/** Maiúsculas sem ponto, traço, barra e espaço, como a busca de produto compara códigos. */
const limparSql = (campo: string) => `TRANSLATE(UPPER(${campo}), 'A.-/ ', 'A')`;

const texto = (v: string | null | undefined): string | null => v?.trim() || null;
const numero = (v: string | null | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const idsValidos = (ids: number[]) =>
  [...new Set(ids)].filter((n) => Number.isInteger(n) && n > 0);

type Cache<T> = { valor: T; vence: number } | null;

@Injectable()
export class ComercialErpService {
  private negociacoes: Cache<NegociacaoErp[]> = null;
  private transportadorasCache: Cache<TransportadoraErp[]> = null;
  private empresasCache: Cache<EmpresaErp[]> = null;
  /** Leituras em andamento: duas telas ao mesmo tempo não leem a lista duas vezes. */
  private emAndamento = new Map<string, Promise<unknown>>();
  agora = () => Date.now();

  constructor(
    private readonly gw: GatewayClient,
    private readonly lr: LoadRecordsService,
  ) {}

  /** Negociações ativas na versão vigente (TipoNegociacao), por descrição. */
  async negociacoesVigentes(): Promise<NegociacaoErp[]> {
    if (this.negociacoes && this.negociacoes.vence > this.agora()) return this.negociacoes.valor;
    const valor = await this.umaVez('negociacoes', async () => {
      const { linhas } = await this.lr.faixa(
        {
          entidade: 'TipoNegociacao',
          campos: 'CODTIPVENDA,DESCRTIPVENDA,TAXAJURO,TIPTAXA,TIPJURO,GRUPOAUTOR,DESCMAX,VENDAMAX',
          expressao: TPV_VIGENTE,
          ordem: 'this.DESCRTIPVENDA, this.CODTIPVENDA',
        },
        0,
        MAX_LISTA,
      );
      return linhas.map(paraNegociacao);
    });
    this.negociacoes = { valor, vence: this.agora() + NEGOCIACOES_VALIDADE_MS };
    return valor;
  }

  /** Filiais do grupo pelo REST `/v1/empresas`, em ordem de código. */
  async empresas(): Promise<EmpresaErp[]> {
    if (this.empresasCache && this.empresasCache.vence > this.agora()) {
      return this.empresasCache.valor;
    }
    const valor = await this.umaVez('empresas', async () => {
      const todas: EmpresaErp[] = [];
      for await (const pagina of this.gw.paginar<Record<string, unknown>>(
        '/v1/empresas',
        'empresas',
        {},
        50,
      )) {
        for (const e of pagina) {
          const codemp = Number(e.codigoEmpresa);
          if (!Number.isInteger(codemp) || codemp <= 0) continue;
          todas.push({
            codemp,
            nomefantasia: texto(e.nomeFantasia as string | null),
            razaosocial: texto(e.razaoSocial as string | null),
            cgc: texto(e.cnpjCpf as string | null),
          });
        }
      }
      return todas.sort((a, b) => a.codemp - b.codemp);
    });
    this.empresasCache = { valor, vence: this.agora() + EMPRESAS_VALIDADE_MS };
    return valor;
  }

  /** Transportadoras ativas (Parceiro com TRANSPORTADORA = 'S'), por nome. */
  async transportadoras(): Promise<TransportadoraErp[]> {
    if (this.transportadorasCache && this.transportadorasCache.vence > this.agora()) {
      return this.transportadorasCache.valor;
    }
    const valor = await this.umaVez('transportadoras', async () => {
      const { linhas } = await this.lr.faixa(
        {
          entidade: 'Parceiro',
          campos: 'CODPARC,NOMEPARC,RAZAOSOCIAL,CGC_CPF',
          expressao: `this.TRANSPORTADORA = 'S' AND this.ATIVO = 'S'`,
          ordem: 'this.NOMEPARC, this.CODPARC',
        },
        0,
        MAX_LISTA,
      );
      return linhas.map((l) => ({
        codparc: numero(l.CODPARC),
        nomeparc: l.NOMEPARC ?? '',
        razaosocial: l.RAZAOSOCIAL,
        cgc_cpf: l.CGC_CPF,
      }));
    });
    this.transportadorasCache = { valor, vence: this.agora() + TRANSPORTADORAS_VALIDADE_MS };
    return valor;
  }

  /**
   * Transportadoras cujo nome, razão social ou CNPJ têm todas as palavras do
   * termo (sem termo, as primeiras por nome).
   */
  async buscarTransportadoras(termo: string, limite: number): Promise<TransportadoraErp[]> {
    const palavras = termo.toUpperCase().split(/\s+/).filter(Boolean);
    const todas = await this.transportadoras();
    return todas
      .filter((t) => {
        const alvo = `${t.nomeparc} ${t.razaosocial ?? ''} ${t.cgc_cpf ?? ''}`.toUpperCase();
        return palavras.every((p) => alvo.includes(p));
      })
      .slice(0, limite);
  }

  /** Nome de um parceiro qualquer (transportadora escolhida no orçamento). */
  async nomeParceiro(codparc: number): Promise<string | null> {
    if (!idsValidos([codparc]).length) return null;
    const l = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: 'CODPARC,NOMEPARC',
      expressao: 'this.CODPARC = ?',
      parametros: [{ valor: codparc, tipo: 'I' }],
      ordem: 'this.CODPARC',
    });
    return texto(l?.NOMEPARC);
  }

  /** Perfil do parceiro (TGFTPP.DESCRTIPPARC, entidade `Perfil`); null sem perfil. */
  async perfilParceiro(codparc: number): Promise<string | null> {
    if (!idsValidos([codparc]).length) return null;
    const l = await this.lr.primeiro({
      entidade: 'Perfil',
      campos: 'CODTIPPARC,DESCRTIPPARC',
      expressao:
        'this.CODTIPPARC = (SELECT P.CODTIPPARC FROM TGFPAR P WHERE P.CODPARC = ?) AND this.CODTIPPARC <> 0',
      parametros: [{ valor: codparc, tipo: 'I' }],
      ordem: 'this.CODTIPPARC',
    });
    return texto(l?.DESCRTIPPARC);
  }

  /** Nome e e-mail do vendedor (TGFVEN, com o usuário ligado como reserva). */
  async vendedor(codvend: number): Promise<VendedorErp | null> {
    if (!idsValidos([codvend]).length) return null;
    const l = await this.lr.primeiro({
      entidade: 'Vendedor',
      campos: 'CODVEND,APELIDO,EMAIL',
      ligadas: { Usuario: 'NOMEUSUCPLT,NOMEUSU,EMAIL' },
      expressao: 'this.CODVEND = ?',
      parametros: [{ valor: codvend, tipo: 'I' }],
      ordem: 'this.CODVEND',
    });
    if (!l) return null;
    return {
      apelido: texto(l.APELIDO),
      nome: texto(l.APELIDO) ?? texto(l.Usuario_NOMEUSUCPLT) ?? texto(l.Usuario_NOMEUSU),
      email: texto(l.EMAIL) ?? texto(l.Usuario_EMAIL),
    };
  }

  /** Descrição, complemento, marca, referência e unidade dos produtos do orçamento. */
  async produtosOrcamento(codprods: number[]): Promise<ProdutoOrcamentoErp[]> {
    const ids = idsValidos(codprods);
    const res: ProdutoOrcamentoErp[] = [];
    for (let i = 0; i < ids.length; i += PRODUTOS_POR_CONSULTA) {
      const lote = ids.slice(i, i + PRODUTOS_POR_CONSULTA);
      const { linhas } = await this.lr.faixa(
        {
          entidade: 'Produto',
          campos: 'CODPROD,DESCRPROD,COMPLDESC,REFERENCIA,MARCA,CODVOL',
          // Inteiros já validados: a lista vai no texto (IN não aceita parâmetro).
          expressao: `this.CODPROD IN (${lote.join(',')})`,
          ordem: 'this.CODPROD',
        },
        0,
        lote.length,
      );
      res.push(
        ...linhas.map((l) => ({
          codprod: numero(l.CODPROD),
          descrprod: l.DESCRPROD,
          compldesc: l.COMPLDESC,
          referencia: l.REFERENCIA,
          marca: l.MARCA,
          codvol: l.CODVOL,
        })),
      );
    }
    return res;
  }

  /**
   * Dos candidatos, os que têm `codigo` como código exato: referência,
   * código do fornecedor (REFFORN), código do parceiro (TGFPAP), de barras
   * (TGFBAR) ou o próprio CODPROD. Ponto, traço, barra e espaço não contam.
   * Vale também a referência com o prefixo da marca que a empresa põe na
   * frente do código do fabricante (BOF000ZS0210 para F000ZS0210).
   */
  async codigosExatos(codigo: string, codprods: number[]): Promise<number[]> {
    const alvo = codigo.toUpperCase().replace(/[.\-/ ]/g, '');
    const ids = idsValidos(codprods).slice(0, PRODUTOS_POR_CONSULTA);
    if (!alvo || !ids.length) return [];

    const condicoes = [
      `${limparSql('this.REFERENCIA')} = ?`,
      `${limparSql('this.REFFORN')} = ?`,
      `this.CODPROD IN (SELECT A.CODPROD FROM TGFPAP A WHERE ${limparSql('A.CODPROPARC')} = ? OR A.CODBARRAPARC = ?)`,
      `this.CODPROD IN (SELECT B.CODPROD FROM TGFBAR B WHERE B.CODBARRA = ?)`,
    ];
    const parametros: { valor: string | number; tipo: 'S' | 'I' }[] = [
      { valor: alvo, tipo: 'S' },
      { valor: alvo, tipo: 'S' },
      { valor: alvo, tipo: 'S' },
      { valor: alvo, tipo: 'S' },
      { valor: alvo, tipo: 'S' },
    ];
    if (/^[A-Z0-9]+$/.test(alvo)) {
      condicoes.push(`REGEXP_LIKE(${limparSql('this.REFERENCIA')}, ?)`);
      parametros.push({ valor: `^[A-Z]{2,8}${alvo}$`, tipo: 'S' });
    }
    if (/^\d{1,9}$/.test(alvo)) {
      condicoes.push('this.CODPROD = ?');
      parametros.push({ valor: Number(alvo), tipo: 'I' });
    }

    const { linhas } = await this.lr.faixa(
      {
        entidade: 'Produto',
        campos: 'CODPROD',
        expressao: `this.CODPROD IN (${ids.join(',')}) AND (${condicoes.join(' OR ')})`,
        parametros,
        ordem: 'this.CODPROD',
      },
      0,
      ids.length,
    );
    return linhas.map((l) => numero(l.CODPROD));
  }

  /**
   * Até 3 produtos inativos (ou fora de revenda) com o código na referência,
   * no código do fornecedor, do parceiro (TGFPAP) ou de barras (TGFBAR). Só o
   * trecho antes do espaço: "SBB271 STD" está como SBB271JSTD.
   */
  async inativosComCodigo(
    codigo: string,
  ): Promise<{ codprod: number; referencia: string | null }[]> {
    const nucleo = codigo.toUpperCase().split(/\s+/)[0].replace(/[.\-/]/g, '');
    if (nucleo.length < 4) return [];
    const like = `%${nucleo}%`;
    const { linhas } = await this.lr.faixa(
      {
        entidade: 'Produto',
        campos: 'CODPROD,REFERENCIA',
        expressao: `NOT (this.ATIVO = 'S' AND this.USOPROD = 'R')
          AND (${limparSql('this.REFERENCIA')} LIKE ? OR ${limparSql('this.REFFORN')} LIKE ?
               OR this.CODPROD IN (SELECT A.CODPROD FROM TGFPAP A WHERE ${limparSql('A.CODPROPARC')} LIKE ?
                                   UNION SELECT B.CODPROD FROM TGFBAR B WHERE B.CODBARRA LIKE ?))`,
        parametros: [
          { valor: like, tipo: 'S' },
          { valor: like, tipo: 'S' },
          { valor: like, tipo: 'S' },
          { valor: like, tipo: 'S' },
        ],
        ordem: 'this.CODPROD',
      },
      0,
      3,
    );
    return linhas.map((l) => ({ codprod: numero(l.CODPROD), referencia: l.REFERENCIA }));
  }

  private async umaVez<T>(chave: string, f: () => Promise<T>): Promise<T> {
    const atual = this.emAndamento.get(chave) as Promise<T> | undefined;
    if (atual) return atual;
    const p = f().finally(() => this.emAndamento.delete(chave));
    this.emAndamento.set(chave, p);
    return p;
  }
}

function paraNegociacao(l: LinhaLR): NegociacaoErp {
  return {
    codtipvenda: numero(l.CODTIPVENDA),
    descricao: l.DESCRTIPVENDA?.trim() ?? '',
    taxajuro: numero(l.TAXAJURO),
    tiptaxa: texto(l.TIPTAXA),
    tipjuro: texto(l.TIPJURO),
    grupoautor: l.GRUPOAUTOR?.trim() ? l.GRUPOAUTOR : null,
    descmax: positivo(l.DESCMAX),
    vendamax: positivo(l.VENDAMAX),
  };
}

/** Número maior que zero, ou null (campo vazio ou 0 = sem limite). */
function positivo(v: string | null | undefined): number | null {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) && n > 0 ? n : null;
}
