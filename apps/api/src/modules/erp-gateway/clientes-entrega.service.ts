import { Injectable, Logger } from '@nestjs/common';
import { GatewayError } from './gateway.client';
import type { EnderecoEntrega } from './tipos-erp';
import { DatasetSaveService } from './dataset-save.service';
import { LinhaLR, LoadRecordsService } from './load-records.service';

/** O que o vendedor vê ao escolher o cliente. */
export type SituacaoErp = {
  cidade_uf: string | null;
  /** NORMAL, BLOQUEADO ou INATIVO, dos campos nativos ATIVO e BLOQUEAR. */
  situacao: string | null;
  /** MOTBLOQ, quando bloqueado. */
  motivo: string | null;
  /** Null quando o ERP não deixou ler (ex.: integração sem acesso ao Financeiro). */
  credito: number | null;
};

/** Contato de entrega a gravar (TGFCTT), com as chaves do endereço já resolvidas. */
export type NovoEnderecoEntrega = {
  nome: string;
  cep: string;
  codend: number;
  numero: string;
  complemento: string | null;
  codbai: number;
  codcid: number;
  /** CNPJ/CPF e inscrição: o ERP recusa pedido com contato de entrega sem documento. */
  documento: Record<string, string>;
};

const CIDADES_VALIDADE_MS = 24 * 60 * 60 * 1000;
const MAX_CIDADES = 1000;
const MAX_TITULOS_CREDITO = 500;

const CAMPOS_CONTATO = 'CODPARC,CODCONTATO,NOMECONTATO,CEP,CODEND,NUMEND,COMPLEMENTO,CODBAI,CODCID,CNPJ,CPF';
const LIGADAS_CONTATO = {
  Endereco: 'NOMEEND',
  Bairro: 'NOMEBAI',
  Cidade: 'NOMECID',
  'Cidade.UnidadeFederativa': 'UF',
};

/**
 * Título de crédito de nota só vale com a nota autorizada (ou sem NF-e/NFS-e
 * a autorizar), como no financeiro do Sankhya. Só tabelas padrão.
 */
const NOTA_VALIDA = `(this.ORIGEM <> 'E' OR EXISTS (
  SELECT 1 FROM TGFCAB CAB, TGFTOP TPO, TGFEMP EMP
   WHERE CAB.NUNOTA = this.NUNOTA AND EMP.CODEMP = CAB.CODEMP
     AND TPO.CODTIPOPER = CAB.CODTIPOPER AND TPO.DHALTER = CAB.DHTIPOPER
     AND (NVL(CAB.STATUSNFE, '.') = 'A' OR NOT (TPO.NFE IN ('N','C','A','D') AND TPO.CODMODDOC IN (55, 65) AND EMP.NFE <> 0))
     AND (NVL(CAB.STATUSNFSE, '.') = 'A' OR NOT (NVL(TPO.NFSE, '.') = 'N' AND EMP.NFSE IN (1, 2)))))`;

const inteiro = (v: string | null | undefined) => Number(v ?? 0) || 0;

/** Situação: inativo pesa mais que bloqueado. */
export function situacaoDe(ativo: string | null, bloquear: string | null): string {
  if (ativo === 'N') return 'INATIVO';
  if (bloquear === 'S') return 'BLOQUEADO';
  return 'NORMAL';
}

/**
 * Crédito de devolução a compensar: saldo dos títulos de crédito em aberto.
 * Se o saldo é a favor da empresa, ou há título dos dois lados, não há crédito.
 */
export function creditoDe(titulos: { recdesp: number; valor: number }[]): number {
  const receita = titulos.filter((t) => t.recdesp === 1).reduce((s, t) => s + t.valor, 0);
  const despesa = titulos.filter((t) => t.recdesp === -1).reduce((s, t) => s + t.valor, 0);
  if (receita > 0 && despesa > 0) return 0;
  if (receita - despesa > 0) return 0;
  return Math.abs(receita - despesa);
}

function paraEndereco(l: LinhaLR): EnderecoEntrega {
  return {
    codcontato: inteiro(l.CODCONTATO),
    descricao: l.NOMECONTATO,
    cep: l.CEP,
    codend: inteiro(l.CODEND),
    logradouro: l.Endereco_NOMEEND ?? null,
    numero: l.NUMEND,
    complemento: l.COMPLEMENTO,
    codbai: inteiro(l.CODBAI),
    bairro: l.Bairro_NOMEBAI ?? null,
    codcid: inteiro(l.CODCID),
    cidade: l.Cidade_NOMECID ?? null,
    uf: l.Cidade_UnidadeFederativa_UF ?? null,
    cnpj: l.CNPJ,
    cpf: l.CPF,
  };
}

/**
 * Situação do cliente e endereços de entrega pela API Gateway: leitura pelo
 * loadRecords (Parceiro, Contato, Cidade, Financeiro) e inclusão do contato
 * de entrega pelo DatasetSP.save. Sem campos AD_*: a situação vem de ATIVO e
 * BLOQUEAR, não do AD_STATUSPARCEIRO da Social.
 */
@Injectable()
export class ClientesEntregaService {
  private readonly logger = new Logger(ClientesEntregaService.name);
  private cidades = new Map<number, { valor: { codcid: number; nome: string }[]; vence: number }>();
  private tipoCredito: { valor: number | null; vence: number } | null = null;

  constructor(
    private readonly lr: LoadRecordsService,
    private readonly ds: DatasetSaveService,
  ) {}

  async situacao(codparc: number): Promise<SituacaoErp | null> {
    const l = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: 'CODPARC,ATIVO,BLOQUEAR,MOTBLOQ',
      ligadas: { Cidade: 'NOMECID', 'Cidade.UnidadeFederativa': 'UF' },
      expressao: 'this.CODPARC = ?',
      parametros: [{ valor: codparc, tipo: 'I' }],
      ordem: 'this.CODPARC',
    });
    if (!l) return null;
    const cidade = l.Cidade_NOMECID?.trim();
    const uf = l.Cidade_UnidadeFederativa_UF?.trim();
    const situacao = situacaoDe(l.ATIVO, l.BLOQUEAR);
    return {
      cidade_uf: cidade && uf ? `${cidade} – ${uf}` : cidade || null,
      situacao,
      motivo: situacao === 'BLOQUEADO' ? l.MOTBLOQ?.trim() || null : null,
      credito: await this.creditoSeDer(codparc),
    };
  }

  /** O crédito é só informativo: sem ele, o cliente ainda pode ser atendido. */
  private async creditoSeDer(codparc: number): Promise<number | null> {
    try {
      return await this.credito(codparc);
    } catch (e) {
      if (!(e instanceof GatewayError)) throw e;
      this.logger.warn(`Crédito do cliente não lido: ${e.message}`);
      return null;
    }
  }

  /** Crédito de devolução (títulos do tipo TIPTITCREDCLI em aberto). */
  async credito(codparc: number): Promise<number> {
    const tipo = await this.tipoTituloCredito();
    if (!tipo) return 0;
    const { linhas } = await this.lr.faixa(
      {
        entidade: 'Financeiro',
        campos: 'NUFIN,RECDESP,VLRDESDOB',
        expressao: `this.CODPARC = ? AND this.RECDESP <> 0 AND this.CODTIPTIT = ?
          AND this.DHBAIXA IS NULL AND this.PROVISAO = 'N' AND ${NOTA_VALIDA}`,
        parametros: [
          { valor: codparc, tipo: 'I' },
          { valor: tipo, tipo: 'I' },
        ],
        ordem: 'this.NUFIN',
      },
      0,
      MAX_TITULOS_CREDITO,
    );
    const valor = creditoDe(
      linhas.map((l) => ({ recdesp: inteiro(l.RECDESP), valor: Number(l.VLRDESDOB ?? 0) || 0 })),
    );
    return Math.round(valor * 100) / 100;
  }

  /** Parâmetro TIPTITCREDCLI (tipo de título do crédito de cliente), por 1 dia. */
  private async tipoTituloCredito(): Promise<number | null> {
    if (this.tipoCredito && this.tipoCredito.vence > Date.now()) return this.tipoCredito.valor;
    const l = await this.lr.primeiro({
      entidade: 'ParametroSistema',
      campos: 'CHAVE,INTEIRO',
      expressao: `this.CHAVE = 'TIPTITCREDCLI'`,
      ordem: 'this.CHAVE',
    });
    const valor = inteiro(l?.INTEIRO) || null;
    this.tipoCredito = { valor, vence: Date.now() + CIDADES_VALIDADE_MS };
    return valor;
  }

  async ufDoParceiro(codparc: number): Promise<{ codcid: number; coduf: number; uf: string } | null> {
    const l = await this.lr.primeiro({
      entidade: 'Parceiro',
      campos: 'CODPARC,CODCID',
      ligadas: { 'Cidade.UnidadeFederativa': 'UF,CODUF' },
      expressao: 'this.CODPARC = ? AND this.CODCID > 0',
      parametros: [{ valor: codparc, tipo: 'I' }],
      ordem: 'this.CODPARC',
    });
    const uf = l?.Cidade_UnidadeFederativa_UF?.trim();
    if (!l || !uf) return null;
    return { codcid: inteiro(l.CODCID), coduf: inteiro(l.Cidade_UnidadeFederativa_CODUF), uf };
  }

  /** Cidades de uma UF, em ordem de nome; guardadas por 1 dia. */
  async cidadesDaUf(coduf: number): Promise<{ codcid: number; nome: string }[]> {
    const c = this.cidades.get(coduf);
    if (c && c.vence > Date.now()) return c.valor;
    const { linhas } = await this.lr.faixa(
      {
        entidade: 'Cidade',
        campos: 'CODCID,NOMECID',
        expressao: 'this.UF = ? AND this.CODCID > 0',
        parametros: [{ valor: coduf, tipo: 'I' }],
        ordem: 'this.NOMECID',
      },
      0,
      MAX_CIDADES,
    );
    const valor = linhas.map((l) => ({ codcid: inteiro(l.CODCID), nome: l.NOMECID ?? '' }));
    this.cidades.set(coduf, { valor, vence: Date.now() + CIDADES_VALIDADE_MS });
    return valor;
  }

  /** Contatos ativos com endereço (os endereços de entrega salvos). */
  async enderecos(codparc: number, codcontato?: number): Promise<EnderecoEntrega[]> {
    const { linhas } = await this.lr.faixa(
      {
        entidade: 'Contato',
        campos: CAMPOS_CONTATO,
        ligadas: LIGADAS_CONTATO,
        expressao: `this.CODPARC = ? AND NVL(this.ATIVO, 'S') = 'S'
          AND NVL(this.CODEND, 0) > 0 AND NVL(this.CODCID, 0) > 0${codcontato ? ' AND this.CODCONTATO = ?' : ''}`,
        parametros: [
          { valor: codparc, tipo: 'I' },
          ...(codcontato ? [{ valor: codcontato, tipo: 'I' as const }] : []),
        ],
        ordem: 'this.CODCONTATO',
      },
      0,
      200,
    );
    return linhas.map(paraEndereco);
  }

  /**
   * Grava o endereço como contato do parceiro e devolve o código do contato.
   * O save não devolve a chave gerada: ela é o maior CODCONTATO do parceiro
   * com o mesmo nome, CEP e número, logo depois de gravar.
   */
  async incluirEndereco(codparc: number, e: NovoEnderecoEntrega): Promise<number> {
    await this.ds.incluir('Contato', {
      CODPARC: codparc,
      NOMECONTATO: e.nome,
      CEP: e.cep,
      CODEND: e.codend,
      NUMEND: e.numero,
      ...(e.complemento ? { COMPLEMENTO: e.complemento } : {}),
      CODBAI: e.codbai,
      CODCID: e.codcid,
      ATIVO: 'S',
      ...e.documento,
    });
    const l = await this.lr.primeiro({
      entidade: 'Contato',
      campos: 'CODCONTATO',
      expressao: 'this.CODPARC = ? AND this.NOMECONTATO = ? AND this.CEP = ? AND this.NUMEND = ?',
      parametros: [
        { valor: codparc, tipo: 'I' },
        { valor: e.nome, tipo: 'S' },
        { valor: e.cep, tipo: 'S' },
        { valor: e.numero, tipo: 'S' },
      ],
      ordem: 'this.CODCONTATO DESC',
    });
    const codcontato = inteiro(l?.CODCONTATO);
    if (!codcontato) throw new Error(`Contato de entrega gravado no parceiro ${codparc}, mas não encontrado`);
    return codcontato;
  }
}
