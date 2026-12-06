import { Injectable } from '@nestjs/common';
import { SankhyaService, sqlInt, sqlString } from './sankhya.service';
import { onlyDigits } from '../../common/utils/documento.util';

export type Parceiro = {
  codparc: number;
  nomeparc: string | null;
  razaosocial: string | null;
  cgc_cpf: string | null;
  email: string | null;
  emailnfe?: string | null;
  cep: string | null;
  tippessoa: string | null;
  ativo: string | null;
  cliente: string | null;
  fornecedor: string | null;
  codvend: number | null;
  codtab: number | null;
  codreg: number | null;
  codcid: number | null;
  codend: number | null;
  codbai: number | null;
  numend: number | null;
  complemento: string | null;
  telefone: string | null;
  identinscestad: string | null;
};

export type SituacaoParceiro = {
  cidade_uf: string | null;
  /** Rótulo do AD_STATUSPARCEIRO (NORMAL, INATIVO, PROTESTADO...). */
  situacao: string | null;
  credito: number | null;
};

/** Endereço de entrega salvo do parceiro: um contato da TGFCTT com endereço. */
export type EnderecoEntrega = {
  codcontato: number;
  descricao: string | null;
  cep: string | null;
  codend: number;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  codbai: number;
  bairro: string | null;
  codcid: number;
  cidade: string | null;
  uf: string | null;
  /** O ERP recusa pedido com contato de entrega sem CNPJ/CPF. */
  cnpj: string | null;
  cpf: string | null;
};

export type PedidoPrincipal = {
  nunota: number;
  codparc: number;
  /** AD_AGUARDCOMPL: a logística espera complemento deste pedido. */
  aguarda_complemento: 'S' | 'N';
  /** Já gerou nota (TGFVAR): não aceita mais complemento. */
  faturado: 'S' | 'N';
  codcontato_entrega: number | null;
  endereco_entrega: string | null;
  cidade_entrega: string | null;
  codparctransp: number | null;
  nometransp: string | null;
  /** Forma de pagamento: o complemento sai na mesma. */
  codtipvenda: number;
  descrtipvenda: string | null;
};

export type ErpVendorData = {
  codusu: number | null;
  nomeusu: string | null;
  nomeusucplt: string | null;
  email: string | null;
  codemp: number | null;
  nomefantasia: string | null;
  razaosocial: string | null;
  cgc: string | null;
  codcencus: number | null;
  codcencuspai: number | null;
  descrcencus: string | null;
};

export type Pedido = {
  nunota: number;
  numnota: number | null;
  dtneg: string | null;
  codparc: number | null;
  nomeparc: string | null;
  vlrnota: number | null;
  statusnota: string | null;
  pendente: string | null;
  codtipoper: number | null;
  codemp: number | null;
  codvend: number | null;
  /// 'S' enquanto o pedido é rascunho vindo do app offline.
  ad_offline: string | null;
  /// Preenchida no ERP quando a nota é confirmada (indica pedido já enviado).
  dtfatur?: string | null;
  /// Quantas linhas o pedido tem. A listagem mostra isso sem abrir o pedido.
  qtd_itens?: number | null;
  cgc_cpf?: string | null;
  /// Só no detalhe: frete, pagamento e transportadora do cabeçalho.
  vlrfrete?: number | null;
  tipfrete?: string | null;
  cif_fob?: string | null;
  codtipvenda?: number | null;
  descrtipvenda?: string | null;
  codparctransp?: number | null;
  nometransp?: string | null;
  codparcredespacho?: number | null;
  nomeredespacho?: string | null;
  vlrdesctot?: number | null;
  observacao?: string | null;
};

/** Filtro da lista de pedidos: busca livre e página (1 em diante). */
export type FiltroPedidos = { busca?: string; pagina?: number };

/**
 * Linha da `AD_TGSPIX`. `status`: 'N' gerada, 'Q' paga, 'E' erro/expirada —
 * 'Q' é o que a regra de liberação do ERP aceita como pago.
 */
/**
 * Opção de entrega. `tipo`: RS retirar na Social, FS Social-Redespacho, TE
 * terceirizada. `cif_fob`: C a Social paga, F o cliente paga, S/R sem frete.
 */
export type OpcaoFrete = {
  codparc: number;
  nome: string;
  tipo: string;
  ordem: number;
  isento: string;
  vlrfrete: string | null;
  cif_fob: string | null;
  minimo_cif: string | null;
  descricao: string | null;
  padrao: string;
};

export type PixCobranca = {
  nunota: number;
  txid: string | null;
  status: string | null;
  valor: number | null;
  copia_e_cola: string | null;
  url_qrcode: string | null;
  expira_em: string | null;
  pago_em: string | null;
};

export type PedidoItem = {
  sequencia: number;
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  qtdneg: number | null;
  vlrunit: number | null;
  vlrtot: number | null;
  codvol: string | null;
  /** Unidades padrão em 1 CODVOL do item; QTDNEG e VLRUNIT estão na padrão. */
  fator: number;
  /** Preço que o ERP deu ao item (tabela do cliente + juro da negociação). */
  precobase: number | null;
  percdesc: number | null;
  vlrdesc: number | null;
};

/** Negociação vigente; veja findNegociacoesAtivas. */
export type NegociacaoRow = {
  codtipvenda: number;
  descricao: string;
  taxajuro: number | null;
  /** E = desconto; U = juro. */
  tiptaxa: string | null;
  /** I = juro somado ao preço do item; O = destacado na nota. */
  tipjuro: string | null;
  vlrmaxvenda: number | null;
};

/** Unidade de venda de um produto; veja findUnidadesVenda. */
export type UnidadeVendaRow = {
  codprod: number;
  codvol: string | null;
  descrvol: string | null;
  /** Unidades padrão em 1 desta. */
  fator: number;
  /** Ajuste de preço da embalagem (TGFVOA.MULTIPVLR); 1 na padrão. */
  multipvlr: number;
};

export type ProdutoEstoque = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  codvol: string | null;
  disponivel: number;
};

export type ProdutoBusca = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  marca: string | null;
  codvol: string | null;
  agrupmin: number | null;
  impoe_agrup: string | null;
  disponivel: number | null;
  preco: number | null;
  /** Preço na promoção vigente (TGFDES); ver precoPromoSql. */
  preco_promo: number | null;
};

export type ProdutoDetalhe = ProdutoBusca & {
  altura: number | null;
  largura: number | null;
  espessura: number | null;
  pesobruto: number | null;
  pesoliq: number | null;
  compldesc: string | null;
  ncm: string | null;
  caracteristicas: string | null;
  codgrupoprod: number | null;
  descrgrupoprod: string | null;
};

/** Empresa/filial do grupo (TSIEMP). */
export type Empresa = {
  codemp: number;
  nomefantasia: string | null;
  razaosocial: string | null;
  cgc: string | null;
};

/** Nó da árvore de grupos de produto (TGFGRU). */
export type GrupoProduto = {
  codgrupoprod: number;
  descrgrupoprod: string | null;
  codgrupai: number | null;
  grau: number | null;
  analitico: string | null;
};

/** Marca livre da TGFPRO com a contagem de produtos ativos de revenda. */
export type MarcaContagem = {
  nome: string;
  produtos: number;
};

/** Linha da carga de produtos. Preço é sempre o da tabela base (CODTAB 0). */
export type ProdutoCarga = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  marca: string | null;
  codvol: string | null;
  agrupmin: number | null;
  impoe_agrup: string | null;
  preco_base: number | null;
  /** Ref. do fornecedor, códigos nos fornecedores e de barras, sem pontuação. */
  codigos: string | null;
};

export type EstoqueCarga = {
  codprod: number;
  codlocal: number;
  estoque: number | null;
  reservado: number | null;
};

export type TabelaPercentual = {
  codtab: number;
  percentual: number | null;
};

/**
 * Endereço do cliente para virar coordenada.
 *
 * `latitude`/`longitude` vêm do próprio cadastro quando existem — é a fonte
 * mais confiável e não custa consulta. Medido: preenchidas em 7.851 dos
 * 30.834 clientes ativos, mas quase todas em contas-casa; em carteira de
 * vendedor de verdade são ~0,5%. O resto precisa ser geocodificado.
 *
 * `latitude` é VARCHAR com vírgula decimal no ERP.
 */
export type ParceiroEndereco = {
  codparc: number;
  nomeparc: string | null;
  latitude: string | null;
  longitude: string | null;
  /** TSIEND.TIPO: "RUA", "AV.", "Av" — o Google acha "Rua L 9", não "L 9". */
  tipo?: string | null;
  logradouro: string | null;
  numend: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  cep: string | null;
};

/**
 * Onde o app B2B grava o check-in. A `AD_CHECKINVIDYA` é do app antigo, que
 * segue gravando lá; separar as tabelas é o que deixa o painel mostrar só as
 * visitas que passaram pela nossa API (com foto).
 */
export const TABELA_CHECKIN = 'AD_CHECKINB2B';

/** Um check-in gravado na AD_CHECKINB2B. */
export type Checkin = {
  codchk: number;
  dhchk: string | null;
  codparc: number;
  codvend: number;
  numlat: string | null;
  numlong: string | null;
  numlatparc: string | null;
  numlongparc: string | null;
  distancia: number | null;
  justif: string | null;
  nomeparc?: string | null;
};

/** Uma faixa da tabela de frete: cidade + intervalo de valor da nota. */
export type FreteFaixa = {
  codcid: number;
  vlrini: number | null;
  vlrfin: number | null;
  vlrfrete: number | null;
  vlrminnf: number | null;
};

export type EstoqueLocal = {
  codemp: number | null;
  nomeempresa: string | null;
  codlocal: number | null;
  descrlocal: string | null;
  estoque: number | null;
  reservado: number | null;
  disponivel: number | null;
  dh_alteracao: string | null;
};

export type TabelaPreco = {
  codtab: number;
  nutab: number;
  dtvigor: string | null;
  percentual: number | null;
};

export type ResumoCliente = {
  comprado_mes: number | null;
  pedidos_mes: number | null;
  pedidos_abertos: number | null;
  valor_aberto: number | null;
  limite_credito: number | null;
  ultima_compra: string | null;
};

export type MetaVendedor = {
  codvend: number;
  apelido: string | null;
  datamov: string | null;
  meta_mes: number | null;
  venda_mes: number | null;
  pedidos_faturar: number | null;
  devolucao_mes: number | null;
  /// "Donos MC" do painel do ERP: excedente líquido acumulado no mês.
  excedente_mes: number | null;
  meta_dia: number | null;
  venda_dia: number | null;
  dias_restantes: number | null;
  dt_atualizacao: string | null;
  /// Pedidos digitados (qualquer status) hoje e no mês, com o valor.
  pedidos_hoje: number | null;
  pedidos_hoje_valor: number | null;
  pedidos_mes: number | null;
  pedidos_mes_valor: number | null;
};

/** Mês fechado de referência para o relatório do vendedor (`AAAA-MM`). */
export type PeriodoMes = {
  ano: number;
  mes: number;
};

const PARCEIRO_FIELDS = [
  'codparc',
  'nomeparc',
  'razaosocial',
  'cgc_cpf',
  'email',
  'emailnfe',
  'cep',
  'tippessoa',
  'ativo',
  'cliente',
  'fornecedor',
  'codvend',
  'codtab',
  'codreg',
  'codcid',
  'codend',
  'codbai',
  'numend',
  'complemento',
  'telefone',
  'identinscestad',
].join(', ');

/**
 * Consultas ao Sankhya usadas no cadastro e no login.
 *
 * As views `vw_js_app_*` da API antiga NÃO existem no Sankhya da Social
 * (confirmado: ORA-00942 em todas, `all_views` retorna zero). Por isso tudo
 * aqui usa tabela padrão: TGFPAR, TGFVEN, TSIUSU, TSIEMP, TSICUS.
 */
const COM_ACENTO = 'ÁÀÃÂÄÉÈÊËÍÌÎÏÓÒÕÔÖÚÙÛÜÇ';
const SEM_ACENTO = 'AAAAAEEEEIIIIOOOOOUUUUC';
const CONECTIVOS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'COM', 'PARA']);

function semAcento(valor: string): string {
  return valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Local de venda liberado (TGFLOC).
 *
 * Exclui locais de garantia (`AD_TIPOLOCAL = 'G'`), avaria (`'A'`), depósito
 * fechado (`'D'`) e locais marcados como indisponíveis para vendedores
 * (`AD_LOCAL_VENDAS = 'S'`, mesma lista sincronizada para a regra 10 do ERP:
 * Sem Local `0`, Divergência Falta `970000000`, Almoxarifado `990000000`).
 * Combina os critérios de `AD_PKG_CATALOGO_FILTROS` e `FC_GETEST_SOCIAL`.
 */
const LOCAL_VENDA_LIBERADO = `l.AD_TIPOLOCAL = 'V' and nvl(l.AD_LOCAL_VENDAS, 'N') <> 'S'`;

/**
 * Filtro do saldo exibido: todas as empresas com a mesma matriz
 * (`TSIEMP.CODEMPMATRIZ`) da empresa informada, como faz o ERP.
 *
 * Medido em produção no 70883: empresa 1 com 9, empresa 4 (MG, matriz 1)
 * com 240 e BOMDIA (50, matriz própria) com 13. O ERP mostra 249 = 1 + 4.
 * Só a empresa do login dava 9; sem filtro, 262.
 */
function empresasDoGrupo(codemp: number) {
  return `e.CODEMP in (
            select g.CODEMP from TSIEMP g
             where nvl(g.CODEMPMATRIZ, g.CODEMP) = (
                   select nvl(m.CODEMPMATRIZ, m.CODEMP) from TSIEMP m
                    where m.CODEMP = ${sqlInt(codemp)}))`;
}

/**
 * Pre\u00e7o da promo\u00e7\u00e3o vigente (TGFDES), pelas functions da pr\u00f3pria Social.
 *
 * `FC_GET_VLR_PROMO_SOCIAL` resolve a promo\u00e7\u00e3o do cliente (geral, do grupo de
 * desconto dele ou s\u00f3 dele) e devolve o pre\u00e7o final. Medido contra pedidos
 * reais: bate com o `VLRUNIT - VLRDESC/QTDNEG` que o ERP gravou (563 -> 8,22;
 * 3877 -> 42,61). Sem cliente, `FC_GET_VLR_PROMO` traz s\u00f3 as promo\u00e7\u00f5es para
 * todos. Sem promo\u00e7\u00e3o, ou promo\u00e7\u00e3o sem valor, devolve nulo ou o pr\u00f3prio pre\u00e7o
 * de tabela \u2014 quem decide se \u00e9 promo\u00e7\u00e3o \u00e9 o `format` do ProductService.
 */
function precoPromoSql(params: {
  codemp: number;
  codtab: number | null;
  codparc?: number;
}): string {
  if (params.codtab === null) return 'null';
  return params.codparc
    ? `FC_GET_VLR_PROMO_SOCIAL(${sqlInt(params.codemp)}, b.CODPROD, ${sqlInt(params.codparc)}, sysdate, 1)`
    : `FC_GET_VLR_PROMO(${sqlInt(params.codemp)}, b.CODPROD, sysdate)`;
}

/**
 * Produtos com promoção vigente na empresa (TGFDES + AD_TGFDESPRO), o mesmo
 * recorte que as functions de precoPromoSql leem. Sem cliente, só as
 * promoções para todos — as do grupo de desconto ou do parceiro não valem para
 * quem não tem um. Com cliente entra tudo, e o ProductService descarta as que
 * não deram preço menor para ele.
 */
function emPromocaoSql(params: { codemp: number; codparc?: number }): string {
  const soGerais = params.codparc
    ? ''
    : `and nvl(DES.CODPARC, 0) = 0
       and DES.GRUPODESCPARC = '***************'
       and nvl(DES.CODVEND, 0) = 0
       and DES.GRUPODESCVEND = '***************'`;
  return `p.CODPROD in (select DESP.CODPROD
                          from AD_TGFDESPRO DESP
                          join TGFDES DES on DES.NUPROMOCAO = DESP.NUPROMOCAO
                         where DES.CODEMP = ${sqlInt(params.codemp)}
                           and trunc(sysdate) between trunc(DES.DTINICIAL) and trunc(DES.DTFINAL)
                           and nvl(DES.AD_E_COTACAO, 'N') = 'N'
                           and (DES.PERCENTUAL > 0 or DES.VLRDESC > 0
                                or DES.VLRVENDA > 0 or DES.USADESCQTD = 'S')
                           ${soGerais})`;
}

@Injectable()
export class SankhyaRepository {
  constructor(private readonly sankhya: SankhyaService) {}

  /**
   * Parceiro por CNPJ/CPF, para o cadastro. A coluna guarda só dígitos.
   *
   * Filtra `cliente = 'S'`: o TGFPAR também tem fornecedores, bancos e
   * transportadoras ativos, e sem esse filtro qualquer um deles conseguiria
   * abrir conta B2B (ex.: 00000000000191 = Banco do Brasil).
   */
  async findParceiroByDocumento(documento: string): Promise<Parceiro | null> {
    return this.sankhya.queryFirst<Parceiro>(
      `select ${PARCEIRO_FIELDS} from TGFPAR
        where trim(cgc_cpf) = ${sqlString(documento)}
          and ativo = 'S' and cliente = 'S'
        order by case when trim(email) is not null then 0
                      when trim(emailnfe) is not null then 1
                      else 2 end,
                 codparc`,
    );
  }

  /**
   * E-mails de contatos ativos do parceiro na TGFCTT (em ordem de CODCONTATO).
   * Usado como fallback no cadastro B2B quando TGFPAR.EMAIL e EMAILNFE estão vazios.
   */
  async findEmailsContatoParceiro(codparc: number): Promise<string[]> {
    const rows = await this.sankhya.query<{ email: string | null }>(
      `select trim(email) as email
         from TGFCTT
        where codparc = ${sqlInt(codparc)}
          and ativo = 'S'
          and trim(email) is not null
        order by codcontato`,
    );
    return rows
      .map((row) => row.email?.trim() ?? '')
      .filter((email) => email.length > 0);
  }

  /**
   * Grava TGFPAR.EMAIL no ERP via saveRecord (respeitando triggers do parceiro).
   * Usado no cadastro B2B quando o parceiro já existia sem EMAIL preenchido.
   */
  async atualizarEmailParceiro(codparc: number, email: string): Promise<void> {
    await this.sankhya.saveRecord(
      'Parceiro',
      { EMAIL: email },
      { CODPARC: codparc },
    );
  }

  /** Parceiro por CODPARC — monta o `customer` devolvido no login B2B. */
  async findParceiroByCodparc(codparc: number): Promise<Parceiro | null> {
    return this.sankhya.queryFirst<Parceiro>(
      `select ${PARCEIRO_FIELDS} from TGFPAR
        where codparc = ${sqlInt(codparc)} and ativo = 'S'`,
    );
  }

  /**
   * O que o vendedor vê ao escolher o cliente: cidade–UF, situação da Social
   * (AD_STATUSPARCEIRO, pelo rótulo da opção) e o crédito de devolução que o
   * cliente tem a compensar. Consultas passadas pelo financeiro da Social.
   *
   * Crédito: títulos do tipo TIPTITCREDCLI em aberto na empresa 1; se o saldo
   * é a favor da Social, ou há título dos dois lados, não há crédito.
   */
  async findSituacaoParceiro(codparc: number): Promise<SituacaoParceiro | null> {
    const p = sqlInt(codparc);
    return this.sankhya.queryFirst<SituacaoParceiro>(
      `select
          (select c.NOMECID || ' – ' || u.UF
             from TGFPAR par, TSICID c, TSIUFS u
            where c.CODCID = par.CODCID and u.CODUF = c.UF
              and par.CODPARC = ${p}) as cidade_uf,
          (select OPTION_LABEL('TGFPAR', 'AD_STATUSPARCEIRO', par.AD_STATUSPARCEIRO)
             from TGFPAR par where par.CODPARC = ${p}) as situacao,
          (select case when RECEITA > 0 and DESPESA > 0 then 0
                       when (RECEITA - DESPESA) > 0 then 0
                       else abs(RECEITA - DESPESA) end
             from (select nvl(sum(case when FIN.RECDESP = -1 then FIN.VLRLIQUIDO end), 0) DESPESA,
                          nvl(sum(case when FIN.RECDESP =  1 then FIN.VLRLIQUIDO end), 0) RECEITA
                     from VGFFIN FIN
                    where FIN.CODPARC = ${p}
                      and FIN.RECDESP <> 0
                      and FIN.CODTIPTIT = (select INTEIRO from TSIPAR where CHAVE = 'TIPTITCREDCLI')
                      and FIN.DHBAIXA is null and FIN.PROVISAO = 'N'
                      and (FIN.ORIGEM <> 'E' or exists (
                            select 1 from TGFCAB CAB, TGFTOP TPO, TGFEMP EMP
                             where CAB.NUNOTA = FIN.NUNOTA and EMP.CODEMP = CAB.CODEMP
                               and TPO.CODTIPOPER = CAB.CODTIPOPER and TPO.DHALTER = CAB.DHTIPOPER
                               and (nvl(CAB.STATUSNFE, '.') = 'A' or not (TPO.NFE in ('N','C','A','D') and TPO.CODMODDOC in (55, 65) and EMP.NFE <> 0))
                               and (nvl(CAB.STATUSNFSE, '.') = 'A' or not (nvl(TPO.NFSE, '.') = 'N' and EMP.NFSE in (1, 2)))))
                      and FIN.CODEMP = 1)) as credito
         from dual`,
    );
  }

  /**
   * CNPJ/CPF e inscrição do parceiro para o contato de entrega: o gatilho do
   * pedido recusa contato sem documento ("CPF ou CNPJ do Contato de Entrega
   * não informado"). É a mesma empresa recebendo em outro endereço.
   */
  async documentoParaContato(codparc: number): Promise<Record<string, string>> {
    const p = await this.findParceiroByCodparc(codparc);
    const doc = onlyDigits(p?.cgc_cpf ?? '');
    const campos: Record<string, string> = doc.length === 11 ? { CPF: doc } : { CNPJ: doc };
    if (p?.identinscestad?.trim()) campos.INSCESTAD = p.identinscestad.trim();
    return campos;
  }

  /**
   * O que o complemento precisa saber do pedido principal: dono, se aguarda
   * complemento, se já virou nota (TGFVAR) e a entrega, que o complemento
   * herda.
   */
  async findPedidoPrincipal(nunota: number): Promise<PedidoPrincipal | null> {
    return this.sankhya.queryFirst<PedidoPrincipal>(
      `select c.NUNOTA as nunota, c.CODPARC as codparc,
              nvl(c.AD_AGUARDCOMPL, 'N') as aguarda_complemento,
              case when exists (select 1 from TGFVAR v where v.NUNOTAORIG = c.NUNOTA)
                   then 'S' else 'N' end as faturado,
              c.CODCONTATOENTREGA as codcontato_entrega,
              ctt.NOMECONTATO as endereco_entrega,
              cid.NOMECID as cidade_entrega,
              c.CODPARCTRANSP as codparctransp, t.RAZAOSOCIAL as nometransp,
              c.CODTIPVENDA as codtipvenda, tpv.DESCRTIPVENDA as descrtipvenda
         from TGFCAB c
         left join TGFCTT ctt on ctt.CODPARC = c.CODPARC and ctt.CODCONTATO = c.CODCONTATOENTREGA
         left join TSICID cid on cid.CODCID = nvl(nullif(c.AD_CODCIDREDESPACHO, 0), ctt.CODCID)
         left join TGFPAR t on t.CODPARC = c.CODPARCTRANSP
         -- Histórica: a versão gravada no pedido.
         left join TGFTPV tpv on tpv.CODTIPVENDA = c.CODTIPVENDA and tpv.DHALTER = c.DHTIPVENDA
        where c.NUNOTA = ${sqlInt(nunota)} and c.TIPMOV = 'P'`,
    );
  }

  /** Cidade e UF do cadastro do parceiro (a UF limita a entrega). */
  async findUfDoParceiro(
    codparc: number,
  ): Promise<{ codcid: number; coduf: number; uf: string } | null> {
    return this.sankhya.queryFirst(
      `select p.CODCID as codcid, c.UF as coduf, u.UF as uf
         from TGFPAR p
         join TSICID c on c.CODCID = p.CODCID
         join TSIUFS u on u.CODUF = c.UF
        where p.CODPARC = ${sqlInt(codparc)}`,
    );
  }

  /** Cidades de uma UF, para trocar a cidade de entrega. */
  async findCidadesDaUf(coduf: number): Promise<{ codcid: number; nome: string }[]> {
    return this.sankhya.query(
      `select CODCID as codcid, NOMECID as nome
         from TSICID
        where UF = ${sqlInt(coduf)} and CODCID > 0
        order by NOMECID`,
    );
  }

  /**
   * Endereços de entrega salvos do parceiro.
   *
   * No Sankhya, mais de um endereço por parceiro é contato com endereço
   * (TGFCTT); o pedido aponta qual em TGFCAB.CODCONTATOENTREGA. Contato sem
   * endereço (só nome/telefone) não entra.
   */
  async findEnderecosEntrega(
    codparc: number,
    codcontato?: number,
  ): Promise<EnderecoEntrega[]> {
    return this.sankhya.query<EnderecoEntrega>(
      `select t.CODCONTATO as codcontato, t.NOMECONTATO as descricao, t.CEP as cep,
              t.CODEND as codend, e.NOMEEND as logradouro, t.NUMEND as numero,
              t.COMPLEMENTO as complemento, t.CODBAI as codbai, b.NOMEBAI as bairro,
              t.CODCID as codcid, c.NOMECID as cidade, u.UF as uf,
              t.CNPJ as cnpj, t.CPF as cpf
         from TGFCTT t
         left join TSIEND e on e.CODEND = t.CODEND
         left join TSIBAI b on b.CODBAI = t.CODBAI
         left join TSICID c on c.CODCID = t.CODCID
         left join TSIUFS u on u.CODUF = c.UF
        where t.CODPARC = ${sqlInt(codparc)}
          and nvl(t.ATIVO, 'S') = 'S'
          and nvl(t.CODEND, 0) > 0 and nvl(t.CODCID, 0) > 0
          ${codcontato ? `and t.CODCONTATO = ${sqlInt(codcontato)}` : ''}
        order by t.CODCONTATO`,
    );
  }

  /**
   * Vendedor de atendimento quando o parceiro não tem CODVEND próprio.
   *
   * A API antiga escolhia a filial por proximidade de CEP e caía para
   * `codemp = 22`. Nenhum dos dois funciona aqui: a view VW_JS_APP_EMPRESA
   * não existe e não há CODEMP 22 no TSIEMP. Usamos o gerente ativo
   * (TIPVEND='G'), que é o fallback natural — a base tem exatamente um.
   */
  /** Mesma regra do TRG_INC_TGFPAR para o CODVEND do parceiro. */
  async vendedorAtivo(codvend: number): Promise<boolean> {
    const r = await this.sankhya.queryFirst<{ n: number }>(
      `select count(1) as n from TGFVEN where codvend = ${sqlInt(codvend)} and ativo = 'S'`,
    );
    return Number(r?.n ?? 0) > 0;
  }

  async findFallbackSeller(): Promise<{ codvend: number } | null> {
    return this.sankhya.queryFirst<{ codvend: number }>(
      `select codvend from TGFVEN
        where ativo = 'S' and tipvend in ('S', 'G')
        order by case tipvend when 'S' then 0 else 1 end, codvend`,
    );
  }

  /**
   * Monta cláusulas WHERE e prefixo de ordenação para busca/listagem em TGFPAR.
   *
   *  - termo numérico (ou CNPJ/CPF com pontuação) -> casa CODPARC exato (com
   *    prioridade na ordenação) e também CGC_CPF contendo os dígitos;
   *  - termo textual -> normaliza acentos e exige todas as palavras em
   *    RAZAOSOCIAL/NOMEPARC ou em TSICID.NOMECID (cidade), em qualquer ordem.
   */
  private filtrosParceiros(params: {
    term?: string | null;
    codvend?: number | null;
    ativo?: 'S' | 'N' | 'todos';
    tipo?: 'F' | 'J';
    comEmail?: boolean;
    propria?: boolean;
  }): { where: string; ordemPrefixo: string } {
    const condicoes: string[] = [`cliente = 'S'`];
    let ordemPrefixo = '';

    if (params.codvend) {
      condicoes.push(
        params.propria
          ? carteiraPropria('TGFPAR', params.codvend)
          : daCarteira('TGFPAR', params.codvend),
      );
    }
    if (params.ativo === 'N') {
      condicoes.push(`ativo = 'N'`);
    } else if (params.ativo !== 'todos') {
      condicoes.push(`ativo = 'S'`);
    }
    if (params.tipo === 'F') {
      condicoes.push(`tippessoa = 'F'`);
    } else if (params.tipo === 'J') {
      condicoes.push(`nvl(tippessoa, 'J') <> 'F'`);
    }
    if (params.comEmail) {
      condicoes.push(`trim(email) is not null`);
    }

    const trimmed = params.term?.trim() ?? '';
    if (trimmed) {
      const digits = trimmed.replace(/\D/g, '');
      if (/^[\d.\-/\s]+$/.test(trimmed) && digits.length > 0) {
        const cod = digits.length <= 10 ? Number(digits) : null;
        if (cod !== null && Number.isInteger(cod)) {
          condicoes.push(
            `(codparc = ${sqlInt(cod)} or cgc_cpf like ${sqlString(`%${digits}%`)})`,
          );
          ordemPrefixo = `case when codparc = ${sqlInt(cod)} then 0 else 1 end, `;
        } else {
          condicoes.push(`cgc_cpf like ${sqlString(`%${digits}%`)}`);
        }
      } else {
        const texto = `translate(upper(nvl(razaosocial, '') || ' ' || nvl(nomeparc, '')), '${COM_ACENTO}', '${SEM_ACENTO}')`;
        const cidade = `translate(upper(nvl(c.NOMECID, '')), '${COM_ACENTO}', '${SEM_ACENTO}')`;
        const palavras = semAcento(trimmed).toUpperCase().split(/\s+/).filter(Boolean);
        if (palavras.length > 0) {
          const porNome = palavras
            .map((palavra) => `${texto} like ${sqlString(`%${palavra}%`)}`)
            .join(' and ');
          const porCidade = palavras
            .map((palavra) => `${cidade} like ${sqlString(`%${palavra}%`)}`)
            .join(' and ');
          condicoes.push(
            `((${porNome}) or codcid in (select c.CODCID from TSICID c where c.CODCID > 0 and ${porCidade}))`,
          );
        }
      }
    }

    return { where: condicoes.join(' and '), ordemPrefixo };
  }

  private ordemParceiros(ordem?: 'az' | 'za' | 'cod'): string {
    if (ordem === 'cod') return 'codparc asc';
    if (ordem === 'za') {
      return 'upper(coalesce(nomeparc, razaosocial)) desc nulls last, codparc desc';
    }
    return 'upper(coalesce(nomeparc, razaosocial)) asc nulls last, codparc asc';
  }

  /**
   * Busca de clientes por código, CNPJ/CPF, razão social, nome fantasia ou cidade.
   * Sempre `cliente = 'S'`; `ativo` padrão só os ativos.
   */
  async searchParceiros(
    term: string,
    limit = 50,
    codvend?: number | null,
    ativo: 'S' | 'N' | 'todos' = 'S',
    pagina = 1,
  ): Promise<Parceiro[]> {
    const pag = Math.max(pagina, 1);
    const offset = (pag - 1) * limit;
    const { where, ordemPrefixo } = this.filtrosParceiros({ term, codvend, ativo });

    return this.sankhya.query<Parceiro>(
      `select ${PARCEIRO_FIELDS} from TGFPAR
        where ${where}
        order by ${ordemPrefixo}${this.ordemParceiros('az')}
        offset ${sqlInt(offset)} rows fetch next ${sqlInt(limit)} rows only`,
    );
  }

  /**
   * Clientes da carteira do vendedor.
   *
   * O limite padrão serve ao combo; a carga offline do app pede `limit` alto.
   */
  async findParceirosBySeller(
    codvend: number,
    limit = 50,
    ativo: 'S' | 'N' | 'todos' = 'S',
    pagina = 1,
    propria = false,
  ): Promise<Parceiro[]> {
    const pag = Math.max(pagina, 1);
    const offset = (pag - 1) * limit;
    const { where } = this.filtrosParceiros({ codvend, ativo, propria });

    return this.sankhya.query<Parceiro>(
      `select ${PARCEIRO_FIELDS} from TGFPAR
        where ${where}
        order by ${this.ordemParceiros('az')}
        offset ${sqlInt(offset)} rows fetch next ${sqlInt(limit)} rows only`,
    );
  }

  /**
   * Listagem e busca paginada de clientes da carteira com contagem total,
   * filtros e ordenação no ERP (evita o corte de 50 registros e vence o teto
   * de 5.000 linhas do DbExplorerSP em carteiras grandes como promotores).
   */
  async listarParceirosPaginado(params: {
    codvend?: number | null;
    term?: string | null;
    ativo?: 'S' | 'N' | 'todos';
    tipo?: 'F' | 'J';
    comEmail?: boolean;
    ordem?: 'az' | 'za' | 'cod';
    pagina?: number;
    limit?: number;
  }): Promise<{ items: Parceiro[]; total: number }> {
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
    const pagina = Math.max(params.pagina ?? 1, 1);
    const offset = (pagina - 1) * limit;
    const { where, ordemPrefixo } = this.filtrosParceiros(params);
    const orderBy = `${ordemPrefixo}${this.ordemParceiros(params.ordem)}`;

    const [contagem, items] = await Promise.all([
      this.sankhya.queryFirst<{ total: number | string }>(
        `select count(1) as total from TGFPAR where ${where}`,
      ),
      this.sankhya.query<Parceiro>(
        `select ${PARCEIRO_FIELDS} from TGFPAR
          where ${where}
          order by ${orderBy}
          offset ${sqlInt(offset)} rows fetch next ${sqlInt(limit)} rows only`,
      ),
    ]);

    return {
      items,
      total: Number(contagem?.total ?? 0),
    };
  }

  /**
   * Resolve o CEP nas chaves de endereço do ERP.
   *
   * TSIEND/TSIBAI/TSICID não guardam CEP (a API antiga usava o serviço
   * PesquisaCepSP). Aqui o CEP é resolvido pelos parceiros já cadastrados no
   * mesmo CEP — cobre o caso comum e não depende de outro serviço do ERP.
   */
  async findAddressByCep(cep: string): Promise<{
    cep: string;
    codend: number;
    codbai: number;
    codcid: number;
    logradouro: string | null;
    bairro: string | null;
    cidade: string | null;
    uf: string | null;
  } | null> {
    const digits = cep.replace(/\D/g, '');

    // TSICID.UF guarda o CODUF; a sigla vem do TSIUFS.
    return this.sankhya.queryFirst(
      `select p.cep as cep, p.codend as codend, p.codbai as codbai,
              p.codcid as codcid, e.NOMEEND as logradouro, b.NOMEBAI as bairro,
              c.NOMECID as cidade, u.UF as uf
         from TGFPAR p
         left join TSIEND e on e.CODEND = p.codend
         left join TSIBAI b on b.CODBAI = p.codbai
         left join TSICID c on c.CODCID = p.codcid
         left join TSIUFS u on u.CODUF = c.UF
        where trim(p.cep) = ${sqlString(digits)}
          and p.codend > 0 and p.codbai > 0 and p.codcid > 0
        group by p.cep, p.codend, p.codbai, p.codcid,
                 e.NOMEEND, b.NOMEBAI, c.NOMECID, u.UF
        order by count(1) desc
        fetch first 1 rows only`,
    );
  }

  /**
   * Mesmos dados, resolvidos a partir do CODVEND.
   *
   * É o caminho da empresa: ela herda empresa/centro de custo do vendedor que
   * a atende, e esse vendedor normalmente não tem vínculo local (só os
   * vendedores que usam o app têm linha em user_integrations). Aqui o CODEMP
   * vem do próprio TGFVEN.
   */
  async findErpDataBySeller(codvend: number): Promise<ErpVendorData | null> {
    return this.sankhya.queryFirst<ErpVendorData>(
      `select u.CODUSU as codusu, u.NOMEUSU as nomeusu, u.NOMEUSUCPLT as nomeusucplt,
              u.EMAIL as email, e.CODEMP as codemp, e.NOMEFANTASIA as nomefantasia,
              e.RAZAOSOCIAL as razaosocial, e.CGC as cgc, c.CODCENCUS as codcencus,
              c.CODCENCUSPAI as codcencuspai, c.DESCRCENCUS as descrcencus
         from TGFVEN v
         left join TSIUSU u on u.CODUSU = v.CODUSU
         left join TSIEMP e on e.CODEMP = v.CODEMP
         left join TSICUS c on c.CODCENCUS = u.CODCENCUSPAD
        where v.CODVEND = ${sqlInt(codvend)}`,
    );
  }

  /**
   * Dados do vendedor no ERP: usuário, empresa e centro de custo.
   * O CODEMP vem do vínculo local — o TSIUSU da Social não o traz.
   */
  async findVendorErpData(
    nomeusu: string,
    codemp: number,
  ): Promise<ErpVendorData | null> {
    return this.sankhya.queryFirst<ErpVendorData>(
      `select u.CODUSU as codusu, u.NOMEUSU as nomeusu, u.NOMEUSUCPLT as nomeusucplt,
              u.EMAIL as email, e.CODEMP as codemp, e.NOMEFANTASIA as nomefantasia,
              e.RAZAOSOCIAL as razaosocial, e.CGC as cgc, c.CODCENCUS as codcencus,
              c.CODCENCUSPAI as codcencuspai, c.DESCRCENCUS as descrcencus
         from TSIUSU u
         left join TSIEMP e on e.CODEMP = ${sqlInt(codemp)}
         left join TSICUS c on c.CODCENCUS = u.CODCENCUSPAD
        where upper(u.NOMEUSU) = ${sqlString(nomeusu.toUpperCase())}`,
    );
  }

  /**
   * Vendedor ativo ligado ao usuário do ERP (TSIUSU.CODVEND). Nem todo
   * usuário tem — na Social a maioria vem com CODVEND = 0.
   */
  async findVendedorDoUsuario(nomeusu: string): Promise<{
    codvend: number;
    codemp: number | null;
    nome: string | null;
    email: string | null;
  } | null> {
    return this.sankhya.queryFirst(
      `select u.CODVEND as codvend, u.CODEMP as codemp,
              coalesce(u.NOMEUSUCPLT, v.APELIDO) as nome, u.EMAIL as email
         from TSIUSU u
         join TGFVEN v on v.CODVEND = u.CODVEND and v.ATIVO = 'S'
        where upper(u.NOMEUSU) = ${sqlString(nomeusu.toUpperCase())}
          and u.CODVEND > 0`,
    );
  }

  /**
   * Pedidos do vendedor. TIPMOV='P' é o que o Sankhya chama de pedido;
   * 'V' já é venda faturada.
   */
  async findPedidosBySeller(
    codvend: number,
    limit = 50,
    filtro: FiltroPedidos = {},
  ): Promise<Pedido[]> {
    return this.listarPedidos(`c.CODVEND = ${sqlInt(codvend)}`, limit, filtro);
  }

  /** Pedidos da empresa, para o B2B — o mesmo formato da lista do vendedor. */
  async findPedidosByCustomer(
    codparc: number,
    limit = 50,
    filtro: FiltroPedidos = {},
  ): Promise<Pedido[]> {
    return this.listarPedidos(`c.CODPARC = ${sqlInt(codparc)}`, limit, filtro);
  }

  /**
   * Lista de pedidos com busca e página.
   *
   * Busca só com dígitos (pontuação de CNPJ ignorada) casa o número do pedido,
   * o da nota ou o CNPJ/CPF; com letras, o nome ou a razão social do cliente.
   */
  private listarPedidos(dono: string, limit: number, filtro: FiltroPedidos) {
    const condicoes = [dono, `c.TIPMOV = 'P'`];
    const busca = filtro.busca?.trim() ?? '';
    const digitos = busca.replace(/[.\-/\s]/g, '');

    if (busca && /^\d+$/.test(digitos)) {
      const numero = Number(digitos);
      const porNumero =
        digitos.length <= 10
          ? `c.NUNOTA = ${sqlInt(numero)} or c.NUMNOTA = ${sqlInt(numero)} or `
          : '';
      condicoes.push(`(${porNumero}p.CGC_CPF like ${sqlString(`%${digitos}%`)})`);
    } else if (busca) {
      const termo = sqlString(`%${busca.toUpperCase()}%`);
      condicoes.push(
        `(upper(p.NOMEPARC) like ${termo} or upper(p.RAZAOSOCIAL) like ${termo})`,
      );
    }

    const pagina = Math.max(filtro.pagina ?? 1, 1);

    return this.sankhya.query<Pedido>(
      `select c.NUNOTA as nunota, c.NUMNOTA as numnota,
              -- Formatado no banco: cru o Sankhya devolve "21072026 00:00:00",
              -- que o DateTime.parse do Dart não lê.
              to_char(c.DTNEG, 'YYYY-MM-DD') as dtneg,
              c.CODPARC as codparc, p.NOMEPARC as nomeparc,
              p.CGC_CPF as cgc_cpf,
              c.VLRNOTA as vlrnota, c.STATUSNOTA as statusnota,
              c.PENDENTE as pendente, c.CODTIPOPER as codtipoper,
              c.CODEMP as codemp, c.CODVEND as codvend,
              c.AD_OFFLINE as ad_offline,
              to_char(c.DTFATUR, 'YYYY-MM-DD') as dtfatur,
              (select count(1) from TGFITE i where i.NUNOTA = c.NUNOTA)
                as qtd_itens
         from TGFCAB c
         left join TGFPAR p on p.CODPARC = c.CODPARC
        where ${condicoes.join(' and ')}
        order by c.DTNEG desc, c.NUNOTA desc
        offset ${sqlInt((pagina - 1) * limit)} rows
        fetch next ${sqlInt(limit)} rows only`,
    );
  }

  /**
   * Números do painel da empresa.
   *
   * Uma consulta só: são quatro cards que saem do mesmo recorte de TGFCAB, e
   * quatro viagens ao ERP para montar uma tela é desperdício.
   */
  async findResumoCliente(codparc: number): Promise<ResumoCliente | null> {
    return this.sankhya.queryFirst<ResumoCliente>(
      `select
          (select nvl(sum(c.VLRNOTA), 0) from TGFCAB c
            where c.CODPARC = ${sqlInt(codparc)} and c.TIPMOV = 'P'
              and c.DTNEG >= trunc(SYSDATE, 'MM')) as comprado_mes,
          (select count(*) from TGFCAB c
            where c.CODPARC = ${sqlInt(codparc)} and c.TIPMOV = 'P'
              and c.DTNEG >= trunc(SYSDATE, 'MM')) as pedidos_mes,
          (select count(*) from TGFCAB c
            where c.CODPARC = ${sqlInt(codparc)} and c.TIPMOV = 'P'
              and c.STATUSNOTA = 'A') as pedidos_abertos,
          (select nvl(sum(c.VLRNOTA), 0) from TGFCAB c
            where c.CODPARC = ${sqlInt(codparc)} and c.TIPMOV = 'P'
              and c.STATUSNOTA = 'A') as valor_aberto,
          (select nvl(max(p.LIMCRED), 0) from TGFPAR p
            where p.CODPARC = ${sqlInt(codparc)}) as limite_credito,
          (select to_char(max(c.DTNEG), 'YYYY-MM-DD') from TGFCAB c
            where c.CODPARC = ${sqlInt(codparc)} and c.TIPMOV = 'P') as ultima_compra
       from dual`,
    );
  }

  /**
   * Transportadora e redespacho que o ERP gravou no pedido.
   *
   * A regra EXIGIR INFORMAR TRANSPORTADORA (STP_VAL_TRANS_NAOINFORMADA) barra
   * a confirmação de pedido sem AD_CODPARCREDESPACHO, e o CACSP só preenche o
   * CODPARCTRANSP.
   */
  /**
   * Transportadora padrão da Social no parceiro.
   * TGFPAR não tem CODPARCTRANSP; o valor que o app usa (ex. 283) fica em
   * AD_CODPARCTRANSPSOCIAL. Sem isto o CACSP grava a nota com transportadora 0.
   */
  async findTranspSocial(codparc: number): Promise<number> {
    const row = await this.sankhya.queryFirst<{ transp: number }>(
      `select nvl(AD_CODPARCTRANSPSOCIAL, 0) as transp
         from TGFPAR where CODPARC = ${sqlInt(codparc)}`,
    );
    return Number(row?.transp ?? 0);
  }

  /**
   * Também a cidade de destino (AD_CODCIDREDESPACHO) e a do parceiro: o CACSP
   * não preenche a de destino, e a conferência (AD_PKG_CONFERENCIA_SOCIAL)
   * procura o frete por ela.
   */
  async findTransporteByNunota(nunota: number): Promise<{
    codparctransp: number;
    redespacho: number;
    cidade: number;
    cidade_parceiro: number;
  } | null> {
    return this.sankhya.queryFirst(
      `select nvl(c.CODPARCTRANSP, 0) as codparctransp,
              nvl(c.AD_CODPARCREDESPACHO, 0) as redespacho,
              nvl(c.AD_CODCIDREDESPACHO, 0) as cidade,
              nvl(p.CODCID, 0) as cidade_parceiro
         from TGFCAB c
         join TGFPAR p on p.CODPARC = c.CODPARC
        where c.NUNOTA = ${sqlInt(nunota)}`,
    );
  }

  async findPedidoByNunota(nunota: number): Promise<Pedido | null> {
    return this.sankhya.queryFirst<Pedido>(
      `select c.NUNOTA as nunota, c.NUMNOTA as numnota,
              -- Formatado no banco: cru o Sankhya devolve "21072026 00:00:00",
              -- que o DateTime.parse do Dart não lê.
              to_char(c.DTNEG, 'YYYY-MM-DD') as dtneg,
              c.CODPARC as codparc, p.NOMEPARC as nomeparc,
              c.VLRNOTA as vlrnota, c.STATUSNOTA as statusnota,
              c.PENDENTE as pendente, c.CODTIPOPER as codtipoper,
              c.CODEMP as codemp, c.CODVEND as codvend,
              c.AD_OFFLINE as ad_offline,
              to_char(c.DTFATUR, 'YYYY-MM-DD') as dtfatur,
              (select count(1) from TGFITE i where i.NUNOTA = c.NUNOTA)
                as qtd_itens,
              p.CGC_CPF as cgc_cpf,
              c.VLRFRETE as vlrfrete, c.TIPFRETE as tipfrete,
              c.CIF_FOB as cif_fob, c.VLRDESCTOT as vlrdesctot,
              c.CODTIPVENDA as codtipvenda, t.DESCRTIPVENDA as descrtipvenda,
              c.CODPARCTRANSP as codparctransp, tr.NOMEPARC as nometransp,
              c.AD_CODPARCREDESPACHO as codparcredespacho,
              rd.NOMEPARC as nomeredespacho,
              -- "Observação Pedido [Social]" é a que o pedido usa; a padrão
              -- do Sankhya fica de reserva para os pedidos que só têm ela.
              nvl(c.AD_OBSPED, c.OBSERVACAO) as observacao
         from TGFCAB c
         left join TGFPAR p on p.CODPARC = c.CODPARC
         -- A negociação tem histórico: vale a versão gravada no pedido.
         left join TGFTPV t on t.CODTIPVENDA = c.CODTIPVENDA
                           and t.DHALTER = c.DHTIPVENDA
         left join TGFPAR tr on tr.CODPARC = c.CODPARCTRANSP
                            and c.CODPARCTRANSP > 0
         left join TGFPAR rd on rd.CODPARC = c.AD_CODPARCREDESPACHO
                            and c.AD_CODPARCREDESPACHO > 0
        where c.NUNOTA = ${sqlInt(nunota)} and c.TIPMOV = 'P'`,
    );
  }

  /**
   * Uma página da carga de produtos.
   *
   * O `DbExplorerSP.executeQuery` devolve no máximo **5.000 linhas por
   * chamada** — medido: pedindo 10.000 e 50.000 vieram 5.000 nas duas. Por
   * isso a carga é paginada, e o cursor é o `CODPROD`, não `offset`: com
   * offset o Oracle reordena e relê tudo a cada página, e o custo cresce.
   *
   * `desde` liga o modo delta: produto cujo cadastro mudou (`DTALTER`) **ou**
   * cujo preço mudou (`TGFEXC.DHALTREG`). São os dois carimbos que existem —
   * o preço vem do `SNK_PRECO`, mas quem muda é a linha do TGFEXC.
   *
   * `USOPROD = 'R'` (revenda) é o que o vendedor pode vender. O resto é
   * consumo, brinde, imobilizado e afins. Medido em homologação, entre os
   * ativos: R 166.962, C 4.614, I 213, S 210, B 186, e mais 53 em outros
   * usos — o filtro tira 5.277 dos 172.239 ativos.
   */
  async syncProdutos(params: {
    depoisDe?: number;
    desde?: string;
    limit?: number;
  }): Promise<ProdutoCarga[]> {
    const limit = Math.min(params.limit ?? 5000, 5000);

    const filtros = [`p.ATIVO = 'S'`, `p.USOPROD = 'R'`];

    if (params.depoisDe) {
      filtros.push(`p.CODPROD > ${sqlInt(params.depoisDe)}`);
    }

    if (params.desde) {
      const quando = sqlString(params.desde);
      filtros.push(
        `(p.DTALTER > to_date(${quando}, 'YYYY-MM-DD HH24:MI:SS')
          or exists (select 1 from TGFEXC x
                      where x.CODPROD = p.CODPROD
                        and x.DHALTREG > to_date(${quando}, 'YYYY-MM-DD HH24:MI:SS')))`,
      );
    }

    return this.sankhya.query<ProdutoCarga>(
      `select b.CODPROD as codprod, b.DESCRPROD as descrprod,
              b.REFERENCIA as referencia, b.MARCA as marca, b.CODVOL as codvol,
              b.AGRUPMIN as agrupmin, b.IMPOE_AGRUP as impoe_agrup,
              SNK_PRECO(0, b.CODPROD) as preco_base,
              -- Os códigos que a busca online também pesquisa (palavraBate),
              -- para o app achar offline pelo código do fornecedor ou de
              -- barras. ~0,5s a mais por página de 5.000, medido.
              translate(upper(b.REFFORN || ' ' ||
                (select listagg(a.CODPROPARC || ' ' || a.CODBARRAPARC, ' ')
                          within group (order by a.CODPARC)
                   from TGFPAP a where a.CODPROD = b.CODPROD) || ' ' ||
                (select listagg(x.CODBARRA, ' ') within group (order by x.CODBARRA)
                   from TGFBAR x where x.CODPROD = b.CODPROD)),
                'A.-/', 'A') as codigos
         from (select p.CODPROD, p.DESCRPROD, p.REFERENCIA, p.MARCA, p.CODVOL,
                      p.REFFORN,
                      nvl(p.AGRUPMIN, 1) as AGRUPMIN,
                      nvl(p.USAIMPAGRUPMIN, 'N') as IMPOE_AGRUP
                 from TGFPRO p
                where ${filtros.join(' and ')}
                order by p.CODPROD
                fetch first ${sqlInt(limit)} rows only) b
        order by b.CODPROD`,
    );
  }

  /**
   * Uma página do estoque.
   *
   * Sem filtro por data de propósito: o TGFEST não tem carimbo de alteração
   * confiável (o `AD_DHALTEST` vem com data única no homologação). Como a
   * varredura inteira custa ~9s — 186ms por página, medido —, sai mais barato
   * rebuscar tudo do que manter um espelho só para saber o que mudou.
   *
   * Cursor composto porque a PK é (CODPROD, CODLOCAL): paginar só por CODPROD
   * perderia locais quando um produto tem mais de um.
   */
  async syncEstoque(params: {
    codemp: number;
    depoisDeProd?: number;
    depoisDeLocal?: number;
    limit?: number;
  }): Promise<EstoqueCarga[]> {
    const limit = Math.min(params.limit ?? 5000, 5000);
    const filtros = [empresasDoGrupo(params.codemp), LOCAL_VENDA_LIBERADO];

    if (params.depoisDeProd) {
      filtros.push(
        `(e.CODPROD > ${sqlInt(params.depoisDeProd)}
          or (e.CODPROD = ${sqlInt(params.depoisDeProd)}
              and e.CODLOCAL > ${sqlInt(params.depoisDeLocal ?? 0)}))`,
      );
    }

    // Agrupa por (CODPROD, CODLOCAL) porque a PK da TGFEST inclui CONTROLE,
    // CODPARC e TIPO: um mesmo local pode ter mais de uma linha (ex.: +197 e
    // -1). Sem o GROUP BY, o SQLite do app (PK codprod+codlocal com REPLACE)
    // sobrescrevia o saldo positivo pelo negativo e mostrava "Sem estoque",
    // além de o cursor (depoisDeProd, depoisDeLocal) pular linhas na virada
    // de página.
    return this.sankhya.query<EstoqueCarga>(
      `select e.CODPROD as codprod, e.CODLOCAL as codlocal,
              sum(e.ESTOQUE) as estoque, sum(nvl(e.RESERVADO, 0)) as reservado
         from TGFEST e
         join TGFLOC l on l.CODLOCAL = e.CODLOCAL
        where ${filtros.join(' and ')}
        group by e.CODPROD, e.CODLOCAL
        order by e.CODPROD, e.CODLOCAL
        fetch first ${sqlInt(limit)} rows only`,
    );
  }

  /**
   * Percentual de cada tabela de preço vigente.
   *
   * É o que deixa a carga pequena. Medido: `SNK_PRECO(23, X) / SNK_PRECO(0, X)`
   * dá 0,97 constante em todos os produtos testados, e a tabela 23 tem
   * `PERCENTUAL = -3`. Ou seja, o preço do cliente é derivado:
   *
   *     preço = preço base (tabela 0) * (1 + PERCENTUAL/100)
   *
   * Assim a carga leva um preço por produto e ~50 percentuais, em vez de
   * preço x produto x tabela.
   *
   * Tabela sem percentual não é derivável — vai com `percentual` nulo, e o app
   * precisa tratar esses clientes buscando o preço online.
   */
  async syncTabelasPreco(): Promise<TabelaPercentual[]> {
    return this.sankhya.query<TabelaPercentual>(
      `select t.CODTAB as codtab, t.PERCENTUAL as percentual
         from TGFTAB t
        where t.DTVIGOR = (select max(t2.DTVIGOR) from TGFTAB t2
                            where t2.CODTAB = t.CODTAB
                              and t2.DTVIGOR <= sysdate)
          and exists (select 1 from TGFPAR p
                       where nvl(p.CODTAB, 0) = t.CODTAB
                         and p.ATIVO = 'S' and p.CLIENTE = 'S')
        order by t.CODTAB`,
    );
  }

  /**
   * Tabela de frete da frota própria, por cidade e faixa de valor do pedido.
   *
   * É o que o `FC_VLRFRETE_SOCIAL` consulta quando o transporte é da Social
   * (`TIPTRANSP = 'S'`): a faixa vigente em que o valor da nota cai define o
   * frete daquela cidade. Frete de transportadora terceira é outro caminho
   * (`TGFRCF` por transportadora) e não entra aqui.
   *
   * Cabe inteira na carga: medido, 11 linhas em 5 cidades.
   */
  async syncFrete(): Promise<FreteFaixa[]> {
    return this.sankhya.query<FreteFaixa>(
      `select c.CODCID as codcid, c.VLRINI as vlrini, c.VLRFIN as vlrfin,
              c.VLRFRETE as vlrfrete, t.VLRMINNF as vlrminnf
         from AD_TABFRT t
         join AD_TABFRTCID c on c.NUTAB = t.NUTAB
        where t.DTVIGOR = (select max(t2.DTVIGOR) from AD_TABFRT t2
                            where t2.NUTAB = t.NUTAB)
        order by c.CODCID, c.VLRINI`,
    );
  }

  /**
   * Endereço da carteira inteira, para o check-in ter contra o que comparar.
   *
   * Vai a carteira toda de uma vez porque a validação é offline: a coordenada
   * precisa estar no aparelho antes de o vendedor chegar no cliente.
   */
  /** Endereço de um cliente, para o check-in resolver a coordenada na hora. */
  async findEnderecoByCodparc(
    codparc: number,
  ): Promise<ParceiroEndereco | null> {
    return this.sankhya.queryFirst<ParceiroEndereco>(
      sqlEnderecoParceiro(codparc),
    );
  }

  /**
   * GPS do vendedor nas últimas visitas ao cliente, dos dois apps
   * (AD_CHECKINB2B e AD_CHECKINVIDYA). É o que mostra onde o cliente fica de
   * fato quando a coordenada do cadastro está errada.
   */
  async findGpsDasVisitas(
    codparc: number,
  ): Promise<{ lat: string | null; lng: string | null; dia: string | null }[]> {
    const cod = sqlInt(codparc);
    return this.sankhya.query(
      `select * from (
         select to_char(NUMLAT) as lat, to_char(NUMLONG) as lng,
                to_char(DHCHK, 'YYYY-MM-DD') as dia
           from ${TABELA_CHECKIN} where CODPARC = ${cod}
         union all
         select to_char(NUMLAT), to_char(NUMLONG), to_char(DHCHK, 'YYYY-MM-DD')
           from AD_CHECKINVIDYA where CODPARC = ${cod}
       ) order by dia desc fetch first 30 rows only`,
    );
  }

  async findEnderecosBySeller(
    codvend: number,
    limit = 5000,
  ): Promise<ParceiroEndereco[]> {
    return this.sankhya.query<ParceiroEndereco>(
      `select p.CODPARC as codparc, p.NOMEPARC as nomeparc,
              p.LATITUDE as latitude, p.LONGITUDE as longitude,
              e.NOMEEND as logradouro, p.NUMEND as numend,
              b.NOMEBAI as bairro, c.NOMECID as cidade, u.UF as uf,
              p.CEP as cep
         from TGFPAR p
         left join TSIEND e on e.CODEND = p.CODEND
         left join TSIBAI b on b.CODBAI = p.CODBAI
         left join TSICID c on c.CODCID = p.CODCID
         left join TSIUFS u on u.CODUF = c.UF
        where ${daCarteira('p', codvend)}
          and p.CLIENTE = 'S' and p.ATIVO = 'S'
        order by p.CODPARC fetch first ${sqlInt(limit)} rows only`,
    );
  }

  /**
   * Check-ins do vendedor, mais recente primeiro.
   *
   * Vem da `AD_CHECKINB2B`, que guarda GPS do vendedor, coordenada do
   * cliente e a distância entre os dois. Ficar no ERP é o que faz o
   * histórico sobreviver à reinstalação do app.
   */
  async findCheckins(codvend: number, limit = 200): Promise<Checkin[]> {
    return this.sankhya.query<Checkin>(
      `select c.CODCHK as codchk, c.DHCHK as dhchk, c.CODPARC as codparc,
              c.CODVEND as codvend, c.NUMLAT as numlat, c.NUMLONG as numlong,
              c.NUMLATPARC as numlatparc, c.NUMLONGPARC as numlongparc,
              c.DISTANCIA as distancia, c.JUSTIF as justif,
              p.NOMEPARC as nomeparc
         from ${TABELA_CHECKIN} c
         left join TGFPAR p on p.CODPARC = c.CODPARC
        where c.CODVEND = ${sqlInt(codvend)}
        order by c.DHCHK desc fetch first ${sqlInt(limit)} rows only`,
    );
  }

  /**
   * Resumo do cliente para gravar snapshot no check-out local (Postgres).
   */
  async findClienteResumoCheckout(codparc: number): Promise<{
    nomeparc: string | null;
    cnpj: string | null;
    cidade: string | null;
  } | null> {
    const row = await this.sankhya.queryFirst<{
      nomeparc: string | null;
      razaosocial: string | null;
      cgc_cpf: string | null;
      nomecid: string | null;
      uf: string | null;
    }>(
      `select p.NOMEPARC as nomeparc, p.RAZAOSOCIAL as razaosocial,
              p.CGC_CPF as cgc_cpf, c.NOMECID as nomecid, u.UF as uf
         from TGFPAR p
         left join TSICID c on c.CODCID = p.CODCID
         left join TSIUFS u on u.CODUF = c.UF
        where p.CODPARC = ${sqlInt(codparc)}`,
    );

    if (!row) return null;

    const nome = row.nomeparc?.trim() || row.razaosocial?.trim() || null;
    const cidade = row.nomecid?.trim()
      ? row.uf?.trim()
        ? `${row.nomecid.trim()}/${row.uf.trim()}`
        : row.nomecid.trim()
      : null;

    return {
      nomeparc: nome,
      cnpj: row.cgc_cpf?.trim() || null,
      cidade,
    };
  }

  /** Apelido do vendedor na TGFVEN (mesma origem exibida na tela de check-ins). */
  async findApelidoVendedor(codvend: number): Promise<string | null> {
    const row = await this.sankhya.queryFirst<{ apelido: string | null }>(
      `select APELIDO as apelido from TGFVEN where CODVEND = ${sqlInt(codvend)}`,
    );
    return row?.apelido?.trim() || null;
  }

  private filtrosCheckinAdmin(params: {
    codvend?: number;
    de?: string;
    ate?: string;
    cliente?: string;
    vendedor?: string;
  }): string[] {
    const filtros: string[] = [];

    if (params.codvend) {
      filtros.push(`c.CODVEND = ${sqlInt(params.codvend)}`);
    }

    // DHCHK é DATE no Oracle; o painel manda AAAA-MM-DD. O `ate` vai com a
    // hora cheia senão o próprio dia escolhido ficaria de fora.
    if (params.de) {
      filtros.push(
        `c.DHCHK >= to_date(${sqlString(params.de)}, 'YYYY-MM-DD')`,
      );
    }

    if (params.ate) {
      filtros.push(
        `c.DHCHK < to_date(${sqlString(params.ate)}, 'YYYY-MM-DD') + 1`,
      );
    }

    const cliente = params.cliente?.trim();
    if (cliente) {
      const like = sqlString(`%${cliente.toUpperCase()}%`);
      const conds = [
        `upper(p.NOMEPARC) like ${like}`,
        `upper(p.RAZAOSOCIAL) like ${like}`,
      ];
      if (/^\d{1,9}$/.test(cliente)) {
        conds.push(`c.CODPARC = ${sqlInt(cliente)}`);
      }
      const digits = cliente.replace(/\D/g, '');
      if (digits.length >= 4) {
        conds.push(`p.CGC_CPF like ${sqlString(`%${digits}%`)}`);
      }
      filtros.push(`(${conds.join(' or ')})`);
    }

    const vendedor = params.vendedor?.trim();
    if (vendedor) {
      const like = sqlString(`%${vendedor.toUpperCase()}%`);
      const conds = [`upper(v.APELIDO) like ${like}`];
      if (/^\d{1,9}$/.test(vendedor)) {
        conds.push(`c.CODVEND = ${sqlInt(vendedor)}`);
      }
      filtros.push(`(${conds.join(' or ')})`);
    }

    return filtros;
  }

  /**
   * Check-ins para o painel de admin: de todos os vendedores, com filtro e paginação.
   *
   * Separada da `findCheckins` porque ali o CODVEND é obrigatório — é a tela
   * do vendedor olhando o próprio histórico. Aqui ele é opcional, e sem ele a
   * consulta varre a tabela inteira; por isso a paginação e os filtros existem.
   *
   * Traz o nome do vendedor junto: no painel a coluna é "quem visitou", e
   * resolver códigos em outra consulta seria ida e volta à toa.
   */
  async findCheckinsAdmin(params: {
    codvend?: number;
    de?: string;
    ate?: string;
    cliente?: string;
    vendedor?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    items: (Checkin & { nomevend?: string | null })[];
    total: number;
  }> {
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 1000);
    const page = Math.max(params.page ?? 1, 1);
    const offset = (page - 1) * limit;
    const filtros = this.filtrosCheckinAdmin(params);
    const onde = filtros.length ? `where ${filtros.join(' and ')}` : '';

    const [contagem, items] = await Promise.all([
      this.sankhya.queryFirst<{ total: number | string }>(
        `select count(1) as total
           from ${TABELA_CHECKIN} c
           left join TGFPAR p on p.CODPARC = c.CODPARC
           left join TGFVEN v on v.CODVEND = c.CODVEND
          ${onde}`,
      ),
      this.sankhya.query<Checkin & { nomevend?: string | null }>(
        `select c.CODCHK as codchk, c.DHCHK as dhchk, c.CODPARC as codparc,
                c.CODVEND as codvend, c.NUMLAT as numlat, c.NUMLONG as numlong,
                c.NUMLATPARC as numlatparc, c.NUMLONGPARC as numlongparc,
                c.DISTANCIA as distancia, c.JUSTIF as justif,
                p.NOMEPARC as nomeparc, v.APELIDO as nomevend
           from ${TABELA_CHECKIN} c
           left join TGFPAR p on p.CODPARC = c.CODPARC
           left join TGFVEN v on v.CODVEND = c.CODVEND
          ${onde}
          order by c.DHCHK desc, c.CODCHK desc
          offset ${sqlInt(offset)} rows fetch next ${sqlInt(limit)} rows only`,
      ),
    ]);

    return {
      items,
      total: Number(contagem?.total ?? 0),
    };
  }

  /**
   * Todos os check-ins para exportação no painel, paginando por CODCHK para
   * vencer o teto de 5.000 linhas do DbExplorerSP.executeQuery.
   */
  async findAllCheckinsAdmin(params: {
    codvend?: number;
    de?: string;
    ate?: string;
    cliente?: string;
    vendedor?: string;
  }): Promise<(Checkin & { nomevend?: string | null })[]> {
    const LOTE = 5000;
    const filtrosBase = this.filtrosCheckinAdmin(params);

    const todos: (Checkin & { nomevend?: string | null })[] = [];
    let cursor: number | null = null;

    while (true) {
      const filtros: string[] =
        cursor === null
          ? filtrosBase
          : [...filtrosBase, `c.CODCHK < ${sqlInt(cursor)}`];
      const onde: string = filtros.length ? `where ${filtros.join(' and ')}` : '';

      const lote: (Checkin & { nomevend?: string | null })[] =
        await this.sankhya.query<Checkin & { nomevend?: string | null }>(
          `select c.CODCHK as codchk, c.DHCHK as dhchk, c.CODPARC as codparc,
                  c.CODVEND as codvend, c.NUMLAT as numlat, c.NUMLONG as numlong,
                  c.NUMLATPARC as numlatparc, c.NUMLONGPARC as numlongparc,
                  c.DISTANCIA as distancia, c.JUSTIF as justif,
                  p.NOMEPARC as nomeparc, v.APELIDO as nomevend
             from ${TABELA_CHECKIN} c
             left join TGFPAR p on p.CODPARC = c.CODPARC
             left join TGFVEN v on v.CODVEND = c.CODVEND
            ${onde}
            order by c.CODCHK desc fetch first ${sqlInt(LOTE)} rows only`,
        );

      todos.push(...lote);
      if (lote.length < LOTE) break;

      const proximo: number = Number(lote[lote.length - 1].codchk);
      if (!Number.isFinite(proximo) || (cursor !== null && proximo >= cursor)) {
        break;
      }
      cursor = proximo;
    }

    return todos;
  }

  /**
   * Próximo CODCHK.
   *
   * A tabela não tem sequence nem trigger — conferido em ALL_SEQUENCES e
   * ALL_TRIGGERS. Duas gravações no mesmo instante pegariam o mesmo número,
   * e é o serviço que trata isso repetindo com o número seguinte.
   *
   * Conta também a `AD_CHECKINVIDYA`: as fotos no Postgres (`checkin_foto`)
   * são chaveadas só pelo CODCHK, e as antigas usam números de lá. Começar
   * do 1 na tabela nova faria visita nova herdar foto de visita velha.
   */
  async proximoCodchk(): Promise<number> {
    const r = await this.sankhya.queryFirst<{ proximo: number }>(
      `select greatest(
                nvl((select max(CODCHK) from ${TABELA_CHECKIN}), 0),
                nvl((select max(CODCHK) from AD_CHECKINVIDYA), 0)
              ) + 1 as proximo
         from dual`,
    );

    return Number(r?.proximo ?? 1);
  }

  /**
   * `CODTAB` do cliente — entrada do `SNK_PRECO`.
   *
   * Sem cliente não há tabela; cai na 0 (genérica), que é o que 16.009 dos
   * clientes ativos usam de qualquer forma.
   */
  async findCodtabDoCliente(codparc?: number): Promise<number> {
    if (!codparc) return 0;

    const linha = await this.sankhya.queryFirst<{ codtab: number | null }>(
      `select nvl(CODTAB, 0) as codtab from TGFPAR
        where CODPARC = ${sqlInt(codparc)}`,
    );

    return Number(linha?.codtab ?? 0);
  }

  /**
   * Busca de produto para a aba de estoque.
   *
   * `SNK_PRECO` fica numa consulta EXTERNA, sobre o resultado já cortado: é
   * function PL/SQL, e chamá-la dentro do filtro faria o Oracle avaliá-la
   * produto a produto nos 172 mil ativos.
   *
   * Código e referência exatos vêm primeiro; depois, a busca por palavras
   * (ver palavraBate), na ordem da descrição.
   */
  async searchProdutos(params: {
    termo?: string;
    codemp: number;
    /** Nulo = catálogo público: a query nem chama o SNK_PRECO. */
    codtab: number | null;
    /** Catálogo público: não consulta saldo de estoque na TGFEST/TGFLOC. */
    semSaldo?: boolean;
    /** Cliente da promoção; sem ele valem só as promoções gerais. */
    codparc?: number;
    /** Faixa da subárvore da categoria; ver produtosPorFiltro. */
    grupoDe?: number;
    grupoAte?: number;
    /** Só os produtos com promoção vigente; ver emPromocaoSql. */
    promocao?: boolean;
    depoisDe?: number;
    limit?: number;
    /**
     * PDV do vendedor: código/referência exata traz só aquela peça, palavra
     * que é uma MARCA filtra por ela, e não entram os similares.
     */
    estrito?: boolean;
  }): Promise<ProdutoBusca[]> {
    const termo = params.termo?.trim() ?? '';
    const limit = params.limit ?? 40;
    const alvo = termo.toUpperCase();

    // Sem termo é a vitrine: lista tudo, e a rolagem vai puxando pelo cursor.
    if (termo.length === 0) {
      return this.produtosPorFiltro('1 = 1', params, limit);
    }

    // Código exato e referência exata vêm no topo da primeira página — quem
    // digita o código quer aquela peça. Mas não param a busca: um número que
    // é CODPROD também pode ser código de fornecedor ou de barras de outra
    // peça, e antes ele escondia todas elas.
    const exatoDe = (t: string) =>
      [
        /^\d+$/.test(termo) ? `${t}.CODPROD = ${sqlInt(termo)}` : null,
        `trim(${t}.REFERENCIA) = ${sqlString(alvo)}`,
      ]
        .filter(Boolean)
        .join(' or ');
    const exato = exatoDe('p');
    const quantosExatos = params.depoisDe ? 0 : Math.min(10, limit - 1);
    const exatos =
      quantosExatos > 0
        ? await this.produtosPorFiltro(`(${exato})`, params, quantosExatos)
        : [];
    if (params.estrito && exatos.length > 0) return exatos;

    // Como a busca do Sankhya: cada palavra, sem acento e sem conectivo, pode
    // estar na descrição, na marca ou nas referências, em qualquer ordem.
    // "lanterna cofran" só acha porque COFRAN é a MARCA, não a descrição.
    // A ordem por descrição põe "DISCO FREIO…" antes de "PASTILHA FREIO
    // (…DISCOVERY…)", que também casa as duas palavras.
    const palavras = semAcento(alvo)
      .split(/\s+/)
      .filter((w) => w && !CONECTIVOS.has(w));
    const termos = palavras.length > 0 ? palavras : [semAcento(alvo)];
    // Estrito: a palavra que é exatamente uma marca vira filtro na MARCA —
    // "fio 1.0 vermelho contact" só traz CONTACT, não as outras marcas que
    // têm CONTACT na descrição.
    const marcas = params.estrito ? await this.marcasEntre(termos) : new Set<string>();
    const bateDe = (t: string) =>
      termos
        .map((w) =>
          marcas.has(w)
            ? `translate(upper(trim(${t}.MARCA)), '${COM_ACENTO}', '${SEM_ACENTO}') = ${sqlString(w)}`
            : this.palavraBate(t, w),
        )
        .join(' and ');

    // Busca por código traz também os similares, como o ERP: "f000zs0210"
    // acha a bobina Bosch e o ERP lista mais 11 — os alternativos dela na
    // TGFPAL e os alternativos desses (a Hella só está ligada à Magneti
    // Marelli e à MTE, não à Bosch). Só com número: numa busca por texto
    // os similares de centenas de resultados afogariam a lista.
    const similares = !params.estrito && /\d/.test(alvo)
      ? await this.similaresDe(`${bateDe('q')} or ${exatoDe('q')}`)
      : [];
    const comSimilares = similares.length
      ? `or p.CODPROD in (${similares.join(',')})`
      : '';

    // Nível de relevância, e a descrição ordena dentro de cada nível:
    //   0 = descrição começa com a 1ª palavra e tem todas ("CHICOTE …");
    //   1 = descrição tem todas ("ALARME (… CHICOTE …)");
    //   2 = só casou pela marca ou referência;
    //   3 = só entrou como similar (TGFPAL).
    // Sem isso, "chicote" listava antes as ~460 ABRAÇADEIRAs da marca
    // TC CHICOTES, que vêm antes de CHICOTE no alfabeto. E "ge1032" punha o
    // GAGE1032 no meio dos seus similares, abaixo do IK9032 e do CE2450.
    // Palavra que virou filtro de marca (estrito) não conta aqui.
    const naDescricao = termos.filter((w) => !marcas.has(w));
    const prioridade = naDescricao.length
      ? (t: string) => {
          const desc = `translate(upper(${t}.DESCRPROD), '${COM_ACENTO}', '${SEM_ACENTO}')`;
          const todas = naDescricao
            .map((w) => `${desc} like ${sqlString(`%${w}%`)}`)
            .join(' and ');
          const soSimilar = similares.length
            ? `when not (${bateDe(t)}) then 3 `
            : '';
          return `case when ${desc} like ${sqlString(`${naDescricao[0]}%`)} and ${todas} then 0
                       when ${todas} then 1 ${soSimilar}else 2 end`;
        }
      : undefined;

    const geral = await this.produtosPorFiltro(
      // Fora os exatos em toda página, senão reaparecem na ordem alfabética.
      `(${bateDe('p')} ${comSimilares})
        and not (${exato})`,
      params,
      limit - exatos.length,
      'descricao',
      prioridade,
    );

    return [...exatos, ...geral];
  }

  /** Quais das palavras são, sozinhas, uma marca cadastrada (TGFPRO.MARCA). */
  private async marcasEntre(palavras: string[]): Promise<Set<string>> {
    const rows = await this.sankhya.query<{ marca: string }>(
      `select distinct translate(upper(trim(MARCA)), '${COM_ACENTO}', '${SEM_ACENTO}') as marca
         from TGFPRO
        where translate(upper(trim(MARCA)), '${COM_ACENTO}', '${SEM_ACENTO}')
              in (${palavras.map(sqlString).join(',')})`,
    );
    return new Set(rows.map((r) => r.marca));
  }

  /**
   * Uma palavra da busca: no texto do produto ou, se tem número, em algum dos
   * códigos que o ERP também pesquisa — código do produto no fornecedor
   * (TGFPAP, diferente da REFERENCIA em 94% dos casos), código de barras
   * (TGFBAR e o do fornecedor) e as referências.
   *
   * Ponto, traço, barra e espaço não contam: "0003320.40", "3320.40" e
   * "332040" acham a mesma lanterna. O `in` não é correlacionado — o Oracle
   * resolve a lista uma vez (~0,5s medido), não por produto.
   */
  private palavraBate(t: string, palavra: string): string {
    const texto = `translate(upper(${t}.DESCRPROD || ' ' || ${t}.MARCA || ' ' || ${t}.REFERENCIA || ' ' || ${t}.REFFORN), '${COM_ACENTO}', '${SEM_ACENTO}')`;
    const noTexto = `${texto} like ${sqlString(`%${palavra}%`)}`;
    const codigo = palavra.replace(/[.\-/ ]/g, '');
    if (!/\d/.test(codigo)) return noTexto;

    const limpar = (campo: string) => `translate(upper(${campo}), 'A.-/ ', 'A')`;
    const like = sqlString(`%${codigo}%`);

    return `(${noTexto}
      or ${limpar(`${t}.REFERENCIA`)} like ${like}
      or ${limpar(`${t}.REFFORN`)} like ${like}
      or ${t}.CODPROD in (select a.CODPROD from TGFPAP a
                        where ${limpar('a.CODPROPARC')} like ${like}
                           or a.CODBARRAPARC like ${like}
                       union
                       select b.CODPROD from TGFBAR b
                        where b.CODBARRA like ${like}))`;
  }

  /**
   * Alternativos (TGFPAL) dos produtos que batem com `condicao` (alias `q`),
   * e os alternativos desses. Em consulta separada: dentro do filtro da
   * busca o Oracle refazia a busca por código para cada nível (6,5s contra
   * 1s). O `in` do Oracle aceita até 1.000 valores.
   */
  private async similaresDe(condicao: string): Promise<number[]> {
    const linhas = await this.sankhya.query<{ n1: number; n2: number | null }>(
      `select a1.CODPRODALT as n1, a2.CODPRODALT as n2
         from TGFPAL a1
         left join TGFPAL a2 on a2.CODPROD = a1.CODPRODALT
        where a1.CODPROD in (select q.CODPROD from TGFPRO q
                              where q.ATIVO = 'S' and (${condicao}))
        fetch first 5000 rows only`,
    );
    const codigos = new Set<number>();
    for (const l of linhas) {
      codigos.add(Number(l.n1));
      if (l.n2 != null) codigos.add(Number(l.n2));
    }
    return [...codigos].slice(0, 1000);
  }

  /** Similares do ERP (TGFPAL), os mesmos do painel "Produtos alternativos". */
  async findSimilares(params: {
    codprod: number;
    codemp: number;
    codtab: number | null;
    codparc?: number;
    /**
     * Lista já conhecida de códigos similares (`TGFPAL`), usada quando o cache
     * em memória já aqueceu para evitar reexecutar a subconsulta em `TGFPAL`.
     */
    codprods?: number[];
  }): Promise<ProdutoBusca[]> {
    if (params.codprods !== undefined) {
      if (params.codprods.length === 0) return [];
      const unicos = [...new Set(params.codprods.map(sqlInt))];
      // Oracle limita lista IN (...) a 1.000 itens (ORA-01795).
      const blocos: string[] = [];
      for (let i = 0; i < unicos.length; i += 1000) {
        blocos.push(`p.CODPROD in (${unicos.slice(i, i + 1000).join(', ')})`);
      }
      const condicao =
        blocos.length === 1 ? blocos[0] : `(${blocos.join(' or ')})`;
      return this.produtosPorFiltro(condicao, params, 100, 'descricao');
    }

    return this.produtosPorFiltro(
      `p.CODPROD in (select a.CODPRODALT from TGFPAL a
                      where a.CODPROD = ${sqlInt(params.codprod)})`,
      params,
      100,
      'descricao',
    );
  }

  /**
   * Só os códigos dos similares (TGFPAL, 1º e 2º nível nos dois sentidos).
   *
   * Consulta leve (sem preço, estoque ou imagem) usada para avisar o vendedor
   * quando o carrinho já contém uma peça semelhante, como no ERP.
   */
  async findCodigosSimilares(codprod: number): Promise<number[]> {
    const id = sqlInt(codprod);
    const linhas = await this.sankhya.query<{ codprod: number }>(
      `select distinct codprod
         from (select a.CODPRODALT as codprod
                 from TGFPAL a
                where a.CODPROD = ${id}
               union
               select a.CODPROD as codprod
                 from TGFPAL a
                where a.CODPRODALT = ${id}
               union
               select a2.CODPRODALT as codprod
                 from TGFPAL a1
                 join TGFPAL a2 on a2.CODPROD = a1.CODPRODALT
                where a1.CODPROD = ${id}
                  and a2.CODPRODALT <> ${id})`,
    );
    return linhas
      .map((l) => Number(l.codprod))
      .filter((n) => Number.isFinite(n) && n !== codprod);
  }

  /**
   * Ordena e pagina por `CODPROD`, não por descrição: o cursor da rolagem
   * infinita precisa de uma chave única e estável. Com `DESCRPROD` (que repete)
   * a página seguinte pularia ou repetiria itens.
   */
  private async produtosPorFiltro(
    condicao: string,
    params: {
      codemp: number;
      codtab: number | null;
      semSaldo?: boolean;
      codparc?: number;
      grupoDe?: number;
      grupoAte?: number;
      promocao?: boolean;
      depoisDe?: number;
    },
    limit: number,
    /**
     * 'descricao' é a ordem da busca, como no ERP. O cursor continua sendo o
     * último CODPROD: a descrição dele vem por subconsulta, e o CODPROD
     * desempata as descrições repetidas sem pular nem repetir item.
     */
    ordem: 'codprod' | 'descricao' = 'codprod',
    /**
     * Só na ordem 'descricao': expressão SQL de nível (alias `t`, menor vem
     * antes); a descrição ordena dentro de cada nível.
     */
    prioridade?: (t: string) => string,
  ): Promise<ProdutoBusca[]> {
    const ultimaDescricao = params.depoisDe
      ? `(select nvl(x.DESCRPROD, ' ') from TGFPRO x where x.CODPROD = ${sqlInt(params.depoisDe)})`
      : '';
    const nivelDe = (t: string) =>
      prioridade && ordem === 'descricao' ? prioridade(t) : null;
    const nivelP = nivelDe('p');
    const ultimoNivel = params.depoisDe && nivelP
      ? `(select ${nivelDe('x')} from TGFPRO x where x.CODPROD = ${sqlInt(params.depoisDe)})`
      : '';
    const depoisNaDescricao = `(nvl(p.DESCRPROD, ' ') > ${ultimaDescricao}
                or (nvl(p.DESCRPROD, ' ') = ${ultimaDescricao}
                    and p.CODPROD > ${sqlInt(params.depoisDe ?? 0)}))`;
    const cursor = !params.depoisDe
      ? ''
      : ordem === 'codprod'
        ? `and p.CODPROD > ${sqlInt(params.depoisDe)}`
        : nivelP
          ? `and (${nivelP} > ${ultimoNivel}
                  or (${nivelP} = ${ultimoNivel} and ${depoisNaDescricao}))`
          : `and ${depoisNaDescricao}`;
    const ordenar = (t: string) =>
      ordem === 'codprod'
        ? `${t}.CODPROD`
        : `${nivelP ? (t === 'b' ? 'b.NIVEL, ' : `${nivelP}, `) : ''}nvl(${t}.DESCRPROD, ' '), ${t}.CODPROD`;

    // A subárvore de uma categoria é faixa contínua de códigos — ver
    // faixaDoGrupo, que explica o porquê e traz a conferência. Filtrar por
    // categoria é então um BETWEEN em coluna numérica, sem recursão.
    const grupo =
      params.grupoDe && params.grupoAte
        ? `and p.CODGRUPOPROD between ${sqlInt(params.grupoDe)} and ${sqlInt(params.grupoAte)}`
        : '';
    const promocao = params.promocao ? `and ${emPromocaoSql(params)}` : '';

    // Catálogo público não tem cliente, logo não tem tabela de preço. Aqui o
    // SNK_PRECO sai da query inteira em vez de o campo sair da resposta:
    // com CODTAB 0 ele devolveria o preço base, que é justamente o que não
    // pode vazar para quem não fez login.
    const preco =
      params.codtab === null
        ? 'null'
        : `SNK_PRECO(${sqlInt(params.codtab)}, b.CODPROD)`;

    // Estoque (TGFEST + TGFLOC + TSIEMP) fica na consulta EXTERNA junto com
    // SNK_PRECO e precoPromoSql: como não entra no WHERE nem no ORDER BY,
    // deixá-lo dentro da subconsulta fazia o Oracle somar saldo de todos os
    // candidatos antes do FETCH FIRST, em vez de só nos `<= limit` cortados.
    // No catálogo público (`semSaldo`), omitimos a subconsulta inteira para
    // evitar trabalho descartado no Oracle e reforçar que saldo não sai do ERP.
    const disponivel = params.semSaldo
      ? 'null'
      : `nvl((select sum(e.ESTOQUE - nvl(e.RESERVADO, 0))
                     from TGFEST e
                     join TGFLOC l on l.CODLOCAL = e.CODLOCAL
                    where e.CODPROD = b.CODPROD
                      and ${empresasDoGrupo(params.codemp)}
                      and ${LOCAL_VENDA_LIBERADO}), 0)`;

    return this.sankhya.query<ProdutoBusca>(
      `select b.CODPROD as codprod, b.DESCRPROD as descrprod,
              b.REFERENCIA as referencia, b.MARCA as marca, b.CODVOL as codvol,
              b.AGRUPMIN as agrupmin, b.IMPOE_AGRUP as impoe_agrup,
              ${disponivel} as disponivel,
              ${preco} as preco,
              ${precoPromoSql(params)} as preco_promo
         from (select p.CODPROD, p.DESCRPROD, p.REFERENCIA, p.MARCA, p.CODVOL,
                      nvl(p.AGRUPMIN, 1) as AGRUPMIN,
                      nvl(p.USAIMPAGRUPMIN, 'N') as IMPOE_AGRUP${nivelP ? `,
                      ${nivelP} as NIVEL` : ''}
                 from TGFPRO p
                where p.ATIVO = 'S' and p.USOPROD = 'R'
                  and ${condicao} ${grupo} ${promocao} ${cursor}
                order by ${ordenar('p')}
                fetch first ${sqlInt(limit)} rows only) b
        order by ${ordenar('b')}`,
    );
  }

  /**
   * Dos candidatos, os que têm `codigo` como código exato — referência, código
   * do fornecedor (TGFPAP), de barras (TGFBAR) ou o próprio CODPROD. Ponto,
   * traço, barra e espaço não contam, como na busca. Vale também a referência
   * com o prefixo da marca que a Social põe na frente do código do fabricante
   * (BOF000ZS0210 para o F000ZS0210 da Bosch), como em
   * findProdutosByCodigosFabricante.
   *
   * É o que separa o produto pedido dos similares que a busca por código traz
   * junto: o agente de orçamento só dá o item por encontrado quando um
   * candidato só bate exato.
   */
  async codigosExatos(codigo: string, codprods: number[]): Promise<number[]> {
    const alvo = codigo.toUpperCase().replace(/[.\-/ ]/g, '');
    if (!alvo || codprods.length === 0) return [];

    const limpar = (campo: string) => `translate(upper(${campo}), 'A.-/ ', 'A')`;
    const valor = sqlString(alvo);
    const lista = codprods.map(sqlInt).join(', ');
    const comPrefixo = /^[A-Z0-9]+$/.test(alvo)
      ? `or regexp_like(${limpar('p.REFERENCIA')}, ${sqlString(`^[A-Z]{2,8}${alvo}$`)})`
      : '';

    const linhas = await this.sankhya.query<{ codprod: number }>(
      `select p.CODPROD as codprod from TGFPRO p
        where p.CODPROD in (${lista})
          and (${limpar('p.REFERENCIA')} = ${valor}
               or ${limpar('p.REFFORN')} = ${valor}
               ${comPrefixo}
               ${/^\d+$/.test(alvo) ? `or p.CODPROD = ${sqlInt(alvo)}` : ''})
       union
       select a.CODPROD from TGFPAP a
        where a.CODPROD in (${lista})
          and (${limpar('a.CODPROPARC')} = ${valor} or a.CODBARRAPARC = ${valor})
       union
       select b.CODPROD from TGFBAR b
        where b.CODPROD in (${lista}) and b.CODBARRA = ${valor}`,
    );
    return linhas.map((l) => Number(l.codprod));
  }

  /**
   * Produtos inativos (ou fora de revenda) com `codigo` na referência, no
   * código do fornecedor ou de barras — os mesmos campos da busca. O agente
   * usa para dizer ao vendedor que o item não achado é cadastro, não falta.
   * Só o código antes do espaço: "SBB271 STD" está como SBB271JSTD.
   */
  async inativosComCodigo(
    codigo: string,
  ): Promise<{ codprod: number; referencia: string | null }[]> {
    const nucleo = codigo.toUpperCase().split(/\s+/)[0].replace(/[.\-/]/g, '');
    if (nucleo.length < 4) return [];

    const limpar = (campo: string) => `translate(upper(${campo}), 'A.-/ ', 'A')`;
    const like = sqlString(`%${nucleo}%`);
    const linhas = await this.sankhya.query<{ codprod: number; referencia: string | null }>(
      `select p.CODPROD as codprod, p.REFERENCIA as referencia from TGFPRO p
        where not (p.ATIVO = 'S' and p.USOPROD = 'R')
          and (${limpar('p.REFERENCIA')} like ${like}
               or ${limpar('p.REFFORN')} like ${like}
               or p.CODPROD in (select a.CODPROD from TGFPAP a
                                 where ${limpar('a.CODPROPARC')} like ${like}
                                union
                                select b.CODPROD from TGFBAR b
                                 where b.CODBARRA like ${like}))
        fetch first 3 rows only`,
    );
    return linhas.map((l) => ({ codprod: Number(l.codprod), referencia: l.referencia }));
  }

  /** Preço de tabela e da promoção de uma lista de produtos. */
  async findPrecosPromocao(params: {
    codprods: number[];
    codemp: number;
    codtab: number;
    codparc?: number;
  }): Promise<Pick<ProdutoBusca, 'codprod' | 'preco' | 'preco_promo'>[]> {
    return this.sankhya.query(
      `select b.CODPROD as codprod,
              SNK_PRECO(${sqlInt(params.codtab)}, b.CODPROD) as preco,
              ${precoPromoSql(params)} as preco_promo
         from TGFPRO b
        where b.CODPROD in (${params.codprods.map(sqlInt).join(', ')})`,
    );
  }

  /** Um produto, com o que a TGFPRO da Social realmente tem. */
  async findProdutoDetalhe(
    codprod: number,
    codemp: number,
    codtab: number | null,
    codparc?: number,
    semSaldo?: boolean,
  ): Promise<ProdutoDetalhe | null> {
    // Ver produtosPorFiltro: nulo tira o SNK_PRECO da query, não da resposta.
    const preco =
      codtab === null ? 'null' : `SNK_PRECO(${sqlInt(codtab)}, b.CODPROD)`;
    // Catálogo público (`semSaldo`): omite a subconsulta de estoque (TGFEST/TGFLOC/TSIEMP).
    const disponivel = semSaldo
      ? 'null'
      : `nvl((select sum(e.ESTOQUE - nvl(e.RESERVADO, 0))
               from TGFEST e
               join TGFLOC l on l.CODLOCAL = e.CODLOCAL
              where e.CODPROD = p.CODPROD
                and ${empresasDoGrupo(codemp)}
                and ${LOCAL_VENDA_LIBERADO}), 0)`;

    return this.sankhya.queryFirst<ProdutoDetalhe>(
      `select b.CODPROD as codprod, b.DESCRPROD as descrprod,
              b.REFERENCIA as referencia, b.MARCA as marca, b.CODVOL as codvol,
              b.AGRUPMIN as agrupmin, b.IMPOE_AGRUP as impoe_agrup,
              b.DISPONIVEL as disponivel, b.COMPLDESC as compldesc,
              b.NCM as ncm, b.CARACTERISTICAS as caracteristicas,
              b.CODGRUPOPROD as codgrupoprod, b.DESCRGRUPOPROD as descrgrupoprod,
              b.ALTURA as altura, b.LARGURA as largura,
              b.ESPESSURA as espessura, b.PESOBRUTO as pesobruto,
              b.PESOLIQ as pesoliq,
              ${preco} as preco,
              ${precoPromoSql({ codemp, codtab, codparc })} as preco_promo
         from (select p.CODPROD, p.DESCRPROD, p.REFERENCIA, p.MARCA, p.CODVOL,
                      p.COMPLDESC, p.NCM, p.CARACTERISTICAS, p.CODGRUPOPROD,
                      p.ALTURA, p.LARGURA, p.ESPESSURA,
                      p.PESOBRUTO, p.PESOLIQ,
                      g.DESCRGRUPOPROD,
                      nvl(p.AGRUPMIN, 1) as AGRUPMIN,
                      nvl(p.USAIMPAGRUPMIN, 'N') as IMPOE_AGRUP,
                      ${disponivel} as DISPONIVEL
                 from TGFPRO p
                 left join TGFGRU g on g.CODGRUPOPROD = p.CODGRUPOPROD
                where p.CODPROD = ${sqlInt(codprod)}) b`,
    );
  }

  /**
   * Filiais do grupo.
   *
   * Existe porque `codemp` é obrigatório em quase toda rota de catálogo e
   * pedido, e não havia de onde o front tirar a lista: o login devolve uma
   * única empresa, a do vínculo, mas a tela precisa deixar escolher a filial
   * de faturamento.
   *
   * As quatro colunas são as mesmas já usadas em findVendorErpData — provadas
   * em produção. `TGFEMP` não serve: na base da Social ela não tem CEP nem
   * AD_CODCENCUS (ORA-00904).
   */
  async listarEmpresas(): Promise<Empresa[]> {
    return this.sankhya.query<Empresa>(
      `select e.CODEMP as codemp, e.NOMEFANTASIA as nomefantasia,
              e.RAZAOSOCIAL as razaosocial, e.CGC as cgc
         from TSIEMP e
        order by e.CODEMP`,
    );
  }

  /**
   * Grupos de produto, por nível da árvore.
   *
   * O `GRAU` importa para escolher o que a tela mostra: 1 são as linhas de
   * veículo (LINHA LEVE, LINHA PESADA, LINHA MOTO — 15 nós), 2 são as
   * categorias de peça que o catálogo exibe (INJEÇÃO ELETRÔNICA, FREIOS,
   * ACESSÓRIOS — 80 nomes distintos), e 4 são os 8.851 analíticos onde o
   * produto de fato pendura. Pedir tudo devolveria 9.342 linhas.
   */
  async listarGruposProduto(params: {
    grau?: number;
    codgrupai?: number;
    /**
     * Só o que é catálogo de peças. Ligado por padrão — ver o porquê abaixo.
     */
    somenteCatalogo?: boolean;
  }): Promise<GrupoProduto[]> {
    const filtros = [`nvl(g.ATIVO, 'S') = 'S'`];

    if (params.grau !== undefined) {
      filtros.push(`g.GRAU = ${sqlInt(params.grau)}`);
    }
    if (params.codgrupai !== undefined) {
      filtros.push(`g.CODGRUPAI = ${sqlInt(params.codgrupai)}`);
    }

    // O TGFGRU é a árvore CONTÁBIL do ERP, não uma taxonomia de loja: ela
    // classifica tudo que a empresa movimenta. Sem filtro, o GRAU 2 devolve 79
    // "categorias" com ADVOCACIA, SOFTWARES, SUPORTE TECNICO, AUDITORIA e
    // PROTETOR AURICULAR no meio das peças.
    //
    // Filtrar por "tem produto ativo de revenda" não resolve — serviço também
    // é cadastrado como produto, e sobram 75. O corte que funciona está no
    // GRAU 1: catálogo é o que pende de uma raiz `LINHA %` (LINHA LEVE, LINHA
    // PESADA, LINHA MOTO, LINHA AGRICOLA…), fora as raízes de despesa e
    // serviço (USO E CONSUMO, SERVIÇOS DE TOMADORES, IMOBILIZADOS, BRINDES…).
    //
    // Com os dois cortes juntos sobram 11 categorias, e são as de peça:
    // ACESSÓRIOS, AR CONDICIONADO, CÂMBIO, DIESEL, ELÉTRICA, EMBREAGEM, FREIO,
    // IGNIÇÃO, INJEÇÃO ELETRÔNICA, MOTOR e SUSPENSÃO.
    const catalogo =
      params.somenteCatalogo === false
        ? ''
        : `and exists (select 1 from TGFGRU raiz
                        where raiz.GRAU = 1
                          and raiz.DESCRGRUPOPROD like 'LINHA %'
                          and g.CODGRUPOPROD between raiz.CODGRUPOPROD
                              and raiz.CODGRUPOPROD + 10000000 - 1)
           and exists (select 1 from TGFPRO p
                        where p.ATIVO = 'S' and p.USOPROD = 'R'
                          and p.CODGRUPOPROD between g.CODGRUPOPROD
                              and g.CODGRUPOPROD + 100000 - 1)`;

    return this.sankhya.query<GrupoProduto>(
      `select g.CODGRUPOPROD as codgrupoprod,
              g.DESCRGRUPOPROD as descrgrupoprod,
              g.CODGRUPAI as codgrupai, g.GRAU as grau,
              g.ANALITICO as analitico
         from TGFGRU g
        where ${filtros.join(' and ')} ${catalogo}
        order by g.DESCRGRUPOPROD`,
    );
  }

  /**
   * Facet de marcas: cada `MARCA` distinta com a contagem de produtos.
   *
   * `MARCA` é VARCHAR livre na TGFPRO, não FK — a TGFMAR deste ERP não é
   * usada. Sem tabela de domínio, a lista só sai de um `group by` sobre os
   * mesmos produtos ativos de revenda da vitrine (`ATIVO='S'` e `USOPROD='R'`).
   *
   * Medido em 2026-08-25: **372ms, 443 nomes** (topo: SKF 4.968). O temor
   * dos 32s vinha do `regexp_like` de findProdutosPorGrupos, não desta
   * agregação. Mesmo assim quem chama (BrandService) cacheia: a tela de
   * Pesquisa dispara a facet junto com a busca, e 372ms em todo keystroke
   * não cabe. `search`/`limit` ficam em memória em cima do cache — filtrar
   * no Oracle a cada tecla reabre a varredura.
   *
   * `count(p.CODPROD)` e não `count(*)`: o DbExplorerSP come o `*` e o
   * Oracle responde ORA-00936.
   */
  async listarMarcas(): Promise<MarcaContagem[]> {
    return this.sankhya.query<MarcaContagem>(
      `select trim(p.MARCA) as nome, count(p.CODPROD) as produtos
         from TGFPRO p
        where p.ATIVO = 'S' and p.USOPROD = 'R'
          and trim(p.MARCA) is not null
        group by trim(p.MARCA)
        order by count(p.CODPROD) desc, trim(p.MARCA)`,
    );
  }

  /** Um grupo, para descobrir o GRAU e montar a faixa da subárvore. */
  async findGrupoProduto(codgrupoprod: number): Promise<GrupoProduto | null> {
    return this.sankhya.queryFirst<GrupoProduto>(
      `select g.CODGRUPOPROD as codgrupoprod,
              g.DESCRGRUPOPROD as descrgrupoprod,
              g.CODGRUPAI as codgrupai, g.GRAU as grau,
              g.ANALITICO as analitico
         from TGFGRU g
        where g.CODGRUPOPROD = ${sqlInt(codgrupoprod)}`,
    );
  }

  /**
   * Faixa de códigos que cobre a subárvore de um grupo.
   *
   * O código do TGFGRU é posicional e **alinhado à direita**: os 3 últimos
   * dígitos são o analítico (GRAU 4), os 2 anteriores o GRAU 3, os 2 anteriores
   * o GRAU 2, e o que sobra à esquerda é o GRAU 1 — que tem largura variável
   * (1 dígito em 10000000 LINHA LEVE, 2 em 970000000). Por isso a largura total
   * varia entre 8 e 9 dígitos e não dá para contar da esquerda.
   *
   *   1 | 05 | 01 | 012   ->  10501012  PLUG ELETRÔNICO (GRAU 4)
   *   97 | 23 | 00 | 000  ->  972300000 ADVOCACIA       (GRAU 2)
   *
   * Como o filho sempre repete o prefixo do pai, a subárvore é faixa contínua:
   * [código, código + salto - 1], com salto de 1, 10^3, 10^5 e 10^7 para os
   * graus 4, 3, 2 e 1.
   *
   * Conferido contra a hierarquia real (CONNECT BY sobre os 9.342 nós): dos
   * 27.834 pares raiz-descendente, **nenhum** cai fora da faixa, e a faixa dos
   * nós de GRAU 2 captura exatamente os mesmos 9.326 nós que o CONNECT BY —
   * sem falso positivo nem falso negativo.
   *
   * Existe para o filtro por categoria: o produto pendura no analítico (GRAU
   * 4), mas a tela filtra pela categoria (GRAU 2).
   */
  async faixaDoGrupo(
    codgrupoprod: number,
  ): Promise<{ de: number; ate: number } | null> {
    const grupo = await this.findGrupoProduto(codgrupoprod);
    if (!grupo) return null;

    const grau = Number(grupo.grau ?? 4);
    const de = Number(grupo.codgrupoprod);
    const salto = grau >= 4 ? 1 : Math.pow(10, 3 + 2 * (3 - grau));

    return { de, ate: de + salto - 1 };
  }

  /**
   * Saldo por local e empresa.
   *
   * `AD_DHALTEST` é campo customizado da Social. No homologação está com a
   * mesma data em todas as 214.924 linhas (marca da cópia da base), então não
   * dá para afirmar que ele acompanha movimento de verdade — vai como
   * informativo, não como base de sincronismo.
   */
  async findEstoquePorLocal(
    codprod: number,
    codemp: number,
  ): Promise<EstoqueLocal[]> {
    return this.sankhya.query<EstoqueLocal>(
      `select e.CODEMP as codemp, emp.NOMEFANTASIA as nomeempresa,
              e.CODLOCAL as codlocal, l.DESCRLOCAL as descrlocal,
              sum(e.ESTOQUE) as estoque, sum(nvl(e.RESERVADO, 0)) as reservado,
              sum(e.ESTOQUE - nvl(e.RESERVADO, 0)) as disponivel,
              to_char(max(e.AD_DHALTEST), 'DD/MM/YYYY HH24:MI:SS') as dh_alteracao
         from TGFEST e
         left join TSIEMP emp on emp.CODEMP = e.CODEMP
         join TGFLOC l on l.CODLOCAL = e.CODLOCAL
        where e.CODPROD = ${sqlInt(codprod)}
          and ${empresasDoGrupo(codemp)}
          and ${LOCAL_VENDA_LIBERADO}
        group by e.CODEMP, emp.NOMEFANTASIA, e.CODLOCAL, l.DESCRLOCAL
       having sum(e.ESTOQUE - nvl(e.RESERVADO, 0)) <> 0
        order by sum(e.ESTOQUE - nvl(e.RESERVADO, 0)) desc`,
    );
  }

  /**
   * Item já gravado, com o preço que o ERP aplicou nele.
   *
   * Existe porque o `incluirAlterarItemNota` exige `VLRUNIT` e não aceita
   * `INFORMARPRECO` — medido: sem preço ele recusa com "O campo 'Preço' deve
   * ser informado.". Para mudar a quantidade, então, reaproveitamos o preço que
   * o próprio ERP já definiu, em vez de recalcular por fora.
   *
   * Tentei deduzir a tabela vigente por `TGFEXC`/`TGFTAB` e cheguei a 130,4196
   * onde o ERP tinha cobrado 126,507 — a regra de escolha de tabela é dele, e
   * reproduzi-la por fora significaria vender por um preço que o ERP não
   * reconhece.
   */
  async findItemNota(
    nunota: number,
    sequencia: number,
  ): Promise<{
    codprod: number;
    qtdneg: number | null;
    vlrunit: number | null;
    precobase: number | null;
    percdesc: number | null;
    codvol: string | null;
    fator: number;
  } | null> {
    return this.sankhya.queryFirst(
      `select i.CODPROD as codprod, i.QTDNEG as qtdneg, i.VLRUNIT as vlrunit,
              i.PRECOBASE as precobase, i.PERCDESC as percdesc, i.CODVOL as codvol,
              case when i.CODVOL = pr.CODVOL then 1
                   else nvl((select max(v.QUANTIDADE) from TGFVOA v
                              where v.CODPROD = i.CODPROD and v.CODVOL = i.CODVOL
                                and v.CONTROLE = ' '
                                and nvl(v.DIVIDEMULTIPLICA, 'M') = 'M'), 1) end as fator
         from TGFITE i
         left join TGFPRO pr on pr.CODPROD = i.CODPROD
        where i.NUNOTA = ${sqlInt(nunota)}
          and i.SEQUENCIA = ${sqlInt(sequencia)}`,
    );
  }

  /**
   * Unidades em que os produtos podem ser vendidos: a padrão (TGFPRO.CODVOL,
   * fator 1) e as alternativas da TGFVOA que dá para vender sem dízima —
   * ativas, genéricas (CONTROLE ' '), que multiplicam e com fator inteiro
   * maior que 1. Fator 1 é só outro nome da padrão e fica de fora.
   *
   * `QUANTIDADE > 1` vem antes do `trunc` de propósito: sem ele a consulta na
   * tabela inteira estoura ORA-01428 em alguma linha com fator zero.
   *
   * Por lista (`codprods`, até 1.000) ou por faixa de CODPROD (carga do app).
   * A faixa traz **só as alternativas**: com a padrão de todo produto da faixa
   * (inativos inclusive) passaria das 5.000 linhas que o executeQuery devolve.
   */
  async findUnidadesVenda(
    filtro: { codprods: number[] } | { de: number; ate: number },
  ): Promise<UnidadeVendaRow[]> {
    if ('codprods' in filtro && !filtro.codprods.length) return [];

    const onde =
      'codprods' in filtro
        ? `in (${filtro.codprods.map(sqlInt).join(',')})`
        : `between ${sqlInt(filtro.de)} and ${sqlInt(filtro.ate)}`;

    const padrao =
      'codprods' in filtro
        ? `select p.CODPROD as codprod, p.CODVOL as codvol,
                  vol.DESCRVOL as descrvol, 1 as fator, 1 as multipvlr
             from TGFPRO p
             left join TGFVOL vol on vol.CODVOL = p.CODVOL
            where p.CODPROD ${onde}
           union all`
        : '';

    return this.sankhya.query<UnidadeVendaRow>(
      `${padrao}
       select v.CODPROD as codprod, v.CODVOL as codvol, vol.DESCRVOL as descrvol,
              v.QUANTIDADE as fator,
              case when nvl(v.MULTIPVLR, 0) <= 0 then 1 else v.MULTIPVLR end as multipvlr
         from TGFVOA v
         join TGFPRO p on p.CODPROD = v.CODPROD
         left join TGFVOL vol on vol.CODVOL = v.CODVOL
        where v.CODPROD ${onde}
          and v.ATIVO = 'S'
          and v.CONTROLE = ' '
          and nvl(v.DIVIDEMULTIPLICA, 'M') = 'M'
          and v.QUANTIDADE > 1
          and v.QUANTIDADE = trunc(v.QUANTIDADE)
          and v.CODVOL <> p.CODVOL`,
    );
  }

  /**
   * Rascunhos que já subiram para o ERP mas ainda não foram enviados.
   *
   * É o que devolve os pedidos do vendedor depois de ele reinstalar o app.
   */
  async findRascunhos(
    filtro: { codvend?: number; codparc?: number },
    limit?: number,
  ): Promise<Pedido[]> {
    const where = filtro.codparc
      ? `c.CODPARC = ${sqlInt(filtro.codparc)}`
      : `c.CODVEND = ${sqlInt(filtro.codvend ?? 0)}`;

    return this.sankhya.query<Pedido>(
      `select c.NUNOTA as nunota, c.NUMNOTA as numnota,
              to_char(c.DTNEG, 'YYYY-MM-DD') as dtneg,
              c.CODPARC as codparc, p.NOMEPARC as nomeparc,
              c.VLRNOTA as vlrnota, c.STATUSNOTA as statusnota,
              c.PENDENTE as pendente, c.CODTIPOPER as codtipoper,
              c.CODEMP as codemp, c.CODVEND as codvend,
              c.AD_OFFLINE as ad_offline,
              to_char(c.DTFATUR, 'YYYY-MM-DD') as dtfatur,
              (select count(1) from TGFITE i where i.NUNOTA = c.NUNOTA)
                as qtd_itens
         from TGFCAB c
         left join TGFPAR p on p.CODPARC = c.CODPARC
        where c.TIPMOV = 'P' and c.AD_OFFLINE = 'S' and ${where}
        order by c.NUNOTA desc
        fetch first ${sqlInt(limit ?? 50)} rows only`,
    );
  }

  async findItensByNunota(nunota: number): Promise<PedidoItem[]> {
    return this.sankhya.query<PedidoItem>(
      `select i.SEQUENCIA as sequencia, i.CODPROD as codprod,
              pr.DESCRPROD as descrprod, pr.REFERENCIA as referencia,
              i.QTDNEG as qtdneg, i.VLRUNIT as vlrunit, i.VLRTOT as vlrtot,
              i.CODVOL as codvol, i.PRECOBASE as precobase,
              i.PERCDESC as percdesc, i.VLRDESC as vlrdesc,
              case when i.CODVOL = pr.CODVOL then 1
                   else nvl((select max(v.QUANTIDADE) from TGFVOA v
                              where v.CODPROD = i.CODPROD and v.CODVOL = i.CODVOL
                                and v.CONTROLE = ' '
                                and nvl(v.DIVIDEMULTIPLICA, 'M') = 'M'), 1) end as fator
         from TGFITE i
         left join TGFPRO pr on pr.CODPROD = i.CODPROD
        where i.NUNOTA = ${sqlInt(nunota)}
        order by i.SEQUENCIA`,
    );
  }

  /**
   * Produtos da Social por código de fabricante.
   *
   * A REFERENCIA daqui é prefixo de marca + código (COFAP+GP30580), então o
   * casamento é por sufixo — mas exigindo prefixo alfabético. Sem isso o
   * código '27340' casa com a referência '127340', que é BALA PECCIN 400G.
   *
   * O saldo é por empresa e local, daí a soma filtrada por CODEMP.
   */
  async findProdutosByCodigosFabricante(
    codigos: string[],
    codemp: number,
  ): Promise<ProdutoEstoque[]> {
    if (codigos.length === 0) return [];

    const condicoes = codigos
      .map((codigo) => {
        const limpo = codigo.toUpperCase().replace(/[^A-Z0-9.-]/g, '');
        // Escapa, não curinga: '.' solto casa 'EXP.1.0' com 'LONAFLEXP1100'.
        const escapado = limpo.replace(/[.\-]/g, (c) => `\\${c}`);
        return `(trim(p.REFERENCIA) = ${sqlString(limpo)}
                 or regexp_like(trim(p.REFERENCIA), '^[A-Z]{2,8}${escapado}$'))`;
      })
      .join(' or ');

    return this.sankhya.query<ProdutoEstoque>(
      `select p.CODPROD as codprod, p.DESCRPROD as descrprod,
              p.REFERENCIA as referencia, p.CODVOL as codvol,
              nvl((select sum(e.ESTOQUE - nvl(e.RESERVADO, 0))
                     from TGFEST e
                     join TGFLOC l on l.CODLOCAL = e.CODLOCAL
                    where e.CODPROD = p.CODPROD
                      and ${empresasDoGrupo(codemp)}
                      and ${LOCAL_VENDA_LIBERADO}), 0) as disponivel
         from TGFPRO p
        where p.ATIVO = 'S' and p.USOPROD = 'R' and (${condicoes})`,
    );
  }

  /**
   * Mesma busca, mas para vários grupos de códigos numa varredura só.
   *
   * Uma consulta por peça custava caro: um Fiat Uno traz 20 peças, e cada
   * chamada varre os 202 mil produtos da TGFPRO com dezenas de `regexp_like`.
   * Medido: 71 segundos, com a tela parada. Aqui é uma varredura para todos os
   * códigos, e o `case` devolve a qual peça cada produto pertence.
   */
  async findProdutosPorGrupos(
    grupos: { chave: string; codigos: string[] }[],
    codemp: number,
  ): Promise<(ProdutoEstoque & { chave: string })[]> {
    const comCodigos = grupos.filter((g) => g.codigos.length > 0);
    if (comCodigos.length === 0) return [];

    // Sem regexp: `regexp_like` não usa índice e é caro por linha. Com 203
    // códigos contra 172 mil produtos ativos, a varredura levava 32 segundos.
    // As mesmas regras aqui viram comparação de sufixo — o `length` corta a
    // maioria das linhas antes de qualquer trabalho de string.
    const condicaoDe = (codigos: string[]) =>
      codigos
        .map((codigo) => {
          const limpo = codigo.toUpperCase().replace(/[^A-Z0-9.-]/g, '');
          const n = limpo.length;
          const ref = 'trim(p.REFERENCIA)';
          const prefixo = `substr(${ref}, 1, length(${ref}) - ${n})`;

          return `(${ref} = ${sqlString(limpo)}
                   or (length(${ref}) between ${n + 2} and ${n + 8}
                       and substr(${ref}, -${n}) = ${sqlString(limpo)}
                       -- Prefixo só de letras, como no '^[A-Z]{2,8}' de antes:
                       -- translate apaga as letras; sobrar algo reprova.
                       and translate(${prefixo},
                                     '#ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#') is null))`;
        })
        .join(' or ');

    // O mesmo produto pode casar com duas peças; o `case` fica com a primeira.
    const chaves = comCodigos
      .map((g) => `when ${condicaoDe(g.codigos)} then ${sqlString(g.chave)}`)
      .join(' ');

    const qualquer = comCodigos
      .map((g) => `(${condicaoDe(g.codigos)})`)
      .join(' or ');

    return this.sankhya.query(
      `select p.CODPROD as codprod, p.DESCRPROD as descrprod,
              p.REFERENCIA as referencia, p.CODVOL as codvol,
              (case ${chaves} end) as chave,
              nvl((select sum(e.ESTOQUE - nvl(e.RESERVADO, 0))
                     from TGFEST e
                     join TGFLOC l on l.CODLOCAL = e.CODLOCAL
                    where e.CODPROD = p.CODPROD
                      and ${empresasDoGrupo(codemp)}
                      and ${LOCAL_VENDA_LIBERADO}), 0) as disponivel
         from TGFPRO p
        where p.ATIVO = 'S' and p.USOPROD = 'R' and (${qualquer})`,
    );
  }

  /** Nomes de logradouro/bairro/cidade a partir das chaves do parceiro. */
  /** OBSERVACOES do parceiro: fora do PARCEIRO_FIELDS por ter até 4000 caracteres. */
  async findObservacoes(codparc: number): Promise<string | null> {
    const row = await this.sankhya.queryFirst<{ observacoes: string | null }>(
      `select OBSERVACOES as observacoes from TGFPAR
        where CODPARC = ${sqlInt(codparc)}`,
    );
    return row?.observacoes ?? null;
  }

  async findAddressByKeys(
    codend: number,
    codbai: number,
    codcid: number,
  ): Promise<{
    logradouro: string | null;
    bairro: string | null;
    cidade: string | null;
    uf: string | null;
  } | null> {
    return this.sankhya.queryFirst(
      `select e.NOMEEND as logradouro, b.NOMEBAI as bairro,
              c.NOMECID as cidade, u.UF as uf
         from TSIEND e
         left join TSIBAI b on b.CODBAI = ${sqlInt(codbai)}
         left join TSICID c on c.CODCID = ${sqlInt(codcid)}
         left join TSIUFS u on u.CODUF = c.UF
        where e.CODEND = ${sqlInt(codend)}`,
    );
  }

  /**
   * Tabela de preço vigente. A antiga pegava todas as vigências e ficava
   * com a mais recente; aqui o corte é no banco.
   */
  async findTabelaPreco(codtab: number): Promise<TabelaPreco | null> {
    return this.sankhya.queryFirst<TabelaPreco>(
      `select CODTAB as codtab, NUTAB as nutab, DTVIGOR as dtvigor,
              PERCENTUAL as percentual
         from TGFTAB
        where CODTAB = ${sqlInt(codtab)}
          and DTVIGOR <= sysdate
        order by DTVIGOR desc`,
    );
  }

  /**
   * Negociações (formas de pagamento) para o seletor do pedido.
   *
   * Não devolve o cadastro inteiro: a TGFTPV tem 1.107 ativas, e um seletor
   * com mil linhas é inútil. Devolve as que já foram usadas, mais usadas
   * primeiro — quando `codvend` vem, as do próprio vendedor.
   */
  async findNegociacoes(
    codvend: number | null,
    limit: number,
  ): Promise<{ codtipvenda: number; descricao: string; usos: number }[]> {
    const doVendedor = codvend ? `and c.CODVEND = ${sqlInt(codvend)}` : '';

    return this.sankhya.query(
      `select t.CODTIPVENDA as codtipvenda,
              t.DESCRTIPVENDA as descricao,
              count(c.NUNOTA) as usos
         from TGFTPV t
         join TGFCAB c on c.CODTIPVENDA = t.CODTIPVENDA
        where t.ATIVO = 'S'
          and c.TIPMOV = 'P'
          -- Corta o histórico: sem isso a contagem varre 2,8 milhões de linhas.
          and c.DTNEG >= add_months(trunc(SYSDATE), -24)
          ${doVendedor}
        group by t.CODTIPVENDA, t.DESCRTIPVENDA
        order by count(c.NUNOTA) desc
        fetch first ${sqlInt(limit)} rows only`,
    );
  }

  /**
   * Todas as negociações ativas, para o cliente escolher qualquer uma.
   *
   * A TGFTPV guarda uma versão por `DHALTER`; vale a mais recente de cada
   * código. Filtrar só `ATIVO = 'S'` em todas as versões traria negociação
   * que foi desativada depois e repetiria as que mudaram de descrição.
   */
  async findNegociacoesAtivas(): Promise<NegociacaoRow[]> {
    return this.sankhya.query(
      `select t.CODTIPVENDA as codtipvenda, t.DESCRTIPVENDA as descricao,
              t.TAXAJURO as taxajuro, t.TIPTAXA as tiptaxa, t.TIPJURO as tipjuro,
              t.AD_VLRMAXVENDA as vlrmaxvenda
         from TGFTPV t
        where t.ATIVO = 'S'
          and t.DHALTER = (select max(x.DHALTER) from TGFTPV x
                            where x.CODTIPVENDA = t.CODTIPVENDA)
        order by t.DESCRTIPVENDA`,
    );
  }

  /**
   * Negociação do pedido na versão gravada nele (CAB.DHTIPVENDA). A TGFTPV é
   * histórica — o mesmo CODTIPVENDA tem uma linha por alteração —, e o limite
   * que vale é o da versão com que o pedido foi feito, como o ERP lê.
   */
  async findNegociacaoDoPedido(nunota: number): Promise<{
    taxajuro: number | null;
    vlrmaxvenda: number | null;
    vlrnota: number | null;
  } | null> {
    return this.sankhya.queryFirst(
      `select t.TAXAJURO as taxajuro, t.AD_VLRMAXVENDA as vlrmaxvenda,
              c.VLRNOTA as vlrnota
         from TGFCAB c
         join TGFTPV t on t.CODTIPVENDA = c.CODTIPVENDA
                      and t.DHALTER = c.DHTIPVENDA
        where c.NUNOTA = ${sqlInt(nunota)}`,
    );
  }

  /**
   * Tolerância sobre o desconto da negociação antes de o ERP pedir liberação
   * (evento 25). Mesmo parâmetro que o TRG_INC_UPD_TGFITE_SOCIAL lê.
   */
  async findToleranciaDesconto(): Promise<number> {
    const linha = await this.sankhya.queryFirst<{ numdec: number | null }>(
      `select max(NUMDEC) as numdec from TSIPAR
        where CHAVE = 'TOLCHAMEVENTO25' and CODUSU = 0`,
    );
    return Number(linha?.numdec ?? 0);
  }

  /**
   * Negociações que exigem cobrança Pix antes da confirmação.
   *
   * É a mesma lista que a regra do ERP lê (`STP_VALIDAR_PAGPIX_SOCIAL`,
   * parâmetro 209): com ela o site sabe quando gerar o Pix, sem fixar código.
   */
  async findNegociacoesPix(): Promise<number[]> {
    const linhas = await this.sankhya.query<{ codtipvenda: number }>(
      `select CODTIPVENDA as codtipvenda from AD_RELPARMTPV where NURELPARM = 209`,
    );
    return linhas.map((l) => Number(l.codtipvenda));
  }

  /** Transportadoras ativas, filtradas por nome, razão social ou CNPJ. */
  async findTransportadoras(
    termo: string,
    limit: number,
  ): Promise<{ codparc: number; nomeparc: string; razaosocial: string | null; cgc_cpf: string | null }[]> {
    const palavras = termo
      .toUpperCase()
      .split(/\s+/)
      .filter(Boolean)
      .map(
        (w) =>
          `upper(NOMEPARC || ' ' || RAZAOSOCIAL || ' ' || CGC_CPF) like ${sqlString(`%${w}%`)}`,
      );

    return this.sankhya.query(
      `select CODPARC as codparc, NOMEPARC as nomeparc,
              RAZAOSOCIAL as razaosocial, CGC_CPF as cgc_cpf
         from TGFPAR
        where TRANSPORTADORA = 'S' and ATIVO = 'S'
          ${palavras.map((w) => `and ${w}`).join(' ')}
        order by NOMEPARC
        fetch first ${sqlInt(limit)} rows only`,
    );
  }

  /** A negociação do pedido é Pix (regra 209)? */
  async pedidoExigePix(nunota: number): Promise<boolean> {
    const linha = await this.sankhya.queryFirst<{ n: number }>(
      `select count(*) as n
         from TGFCAB c
         join AD_RELPARMTPV r on r.CODTIPVENDA = c.CODTIPVENDA
                             and r.NURELPARM = 209
        where c.NUNOTA = ${sqlInt(nunota)}`,
    );
    return Number(linha?.n ?? 0) > 0;
  }

  /**
   * Opções de entrega do cliente, com o frete calculado pelas funções do ERP.
   *
   * As transportadoras saem da `VW_TRANSPSOCIAL_REDESPACHO_FV` (a lista que
   * o ERP mostra para força de vendas): retirar na Social, Social-Redespacho
   * e as terceirizadas com rota até a cidade do cliente. Valor, CIF/FOB e o
   * pedido mínimo para CIF vêm das mesmas `fc_*_social` que a view
   * `FRETE_SOCIAL` usa no botão "Validar Frete Social" — só que com o total
   * do carrinho, para o vendedor ver o frete antes de o pedido existir.
   */
  /**
   * `codcid`: cidade de entrega escolhida; sem ela, a do cadastro do parceiro.
   */
  async findOpcoesFrete(
    codparc: number,
    total: number,
    codcid?: number,
  ): Promise<OpcaoFrete[]> {
    const t = Number.isFinite(total) && total > 0 ? total : 0;
    const valor = t.toFixed(2);
    // Número com ponto, qualquer que seja o NLS da sessão.
    const num = (expr: string) =>
      `to_char(${expr}, 'FM9999990D00', 'NLS_NUMERIC_CHARACTERS=''.,''')`;
    const atende = 'fc_atendecidade_social(o.CODPARC, cli.CODCID, x.TIP)';

    return this.sankhya.query<OpcaoFrete>(
      `select o.CODPARC as codparc, o.RAZAOSOCIAL as nome, o.TIP_FRT as tipo,
              o.ORDEM as ordem, cli.ISENTO as isento,
              case when cli.ISENTO = 'S' then '0'
                   else ${num(`fc_vlrfrete_social(o.CODPARC, cli.CODCID, x.TIP, ${atende}, ${valor})`)}
              end as vlrfrete,
              case when cli.ISENTO = 'S' then 'C'
                   else fc_cif_fob_social(o.CODPARC, cli.CODCID, x.TIP, ${atende}, ${valor})
              end as cif_fob,
              ${num(`fc_vlrmin_social(o.CODPARC, cli.CODCID, x.TIP, ${atende}, ${valor})`)}
                as minimo_cif,
              fc_tabela_frete_social(o.CODPARC, cli.CODCID, x.TIP) as descricao,
              case when o.CODPARC in (cli.TRANSP_CIF, cli.TRANSP_SOCIAL)
                   then 'S' else 'N' end as padrao
         from (select ${codcid ? sqlInt(codcid) : 'p.CODCID'} as CODCID,
                      decode(nvl(p.AD_ISTCOBFRT, 'N'), 'SIM', 'S', 'S', 'S', 'N') as ISENTO,
                      nvl(p.AD_CODTRANSPCIF, 0) as TRANSP_CIF,
                      nvl(p.AD_CODPARCTRANSPSOCIAL, 0) as TRANSP_SOCIAL
                 from TGFPAR p
                where p.CODPARC = ${sqlInt(codparc)}) cli
         join (select distinct CODPARC, RAZAOSOCIAL, TIP_FRT, ORDEM, CODCIDDEST
                 from VW_TRANSPSOCIAL_REDESPACHO_FV) o
           on o.CODCIDDEST = cli.CODCID
        cross apply (select fc_tiptransp_social(o.CODPARC) as TIP from dual) x
        order by o.ORDEM, o.RAZAOSOCIAL`,
    );
  }

  /**
   * Frete do pedido gravado, pela mesma view do botão "Validar Frete Social"
   * (`STP_FRETE_SOCIAL`): é o valor que o ERP aceita, não o que o app estimou.
   */
  async findFretePedido(nunota: number): Promise<{
    vlrfrete: string | null;
    cif_fob: string | null;
    descrfrete: string | null;
  } | null> {
    return this.sankhya.queryFirst(
      `select to_char(VLRFRETE, 'FM9999990D00', 'NLS_NUMERIC_CHARACTERS=''.,''') as vlrfrete,
              CIF_FOB as cif_fob, DESCRFRETE as descrfrete
         from FRETE_SOCIAL
        where NUNOTA = ${sqlInt(nunota)}`,
    );
  }

  /** Cobrança Pix mais recente do pedido, gravada pelo botão do ERP. */
  async findPix(nunota: number): Promise<PixCobranca | null> {
    return this.sankhya.queryFirst<PixCobranca>(
      `select NUNOTA as nunota, TXID as txid, STATUS as status,
              VLRPEDIDO as valor,
              dbms_lob.substr(CHAVE_COPIA_COLA, 4000, 1) as copia_e_cola,
              URL_QRCODEQ as url_qrcode,
              to_char(DH_EXPIRACAO, 'YYYY-MM-DD"T"HH24:MI:SS') as expira_em,
              to_char(DH_BAIXA, 'YYYY-MM-DD"T"HH24:MI:SS') as pago_em
         from AD_TGSPIX
        where NUNOTA = ${sqlInt(nunota)}
        order by IDCONTROLE desc
        fetch first 1 rows only`,
    );
  }

  /**
   * Unidade e local de estoque do produto, para montar o item do pedido.
   *
   * Os dois são por produto — os itens de um mesmo pedido real usam locais
   * diferentes — então não dá para fixar valor nem pedir ao app, que não tem
   * como conhecer esses códigos. O local escolhido é o de maior saldo.
   *
   * Fora os locais que alguma regra de restrição (TGFREG tipo 'R' por Local,
   * ex.: "LOCAIS DESABILITADOS P/ VENDEDORES") proíbe para o usuário que grava
   * o pedido, o vendedor ou a empresa: o gatilho TRG_INC_UPD_TGFITE_CERTIFIC
   * recusaria o item com ORA-20101. `bloqueados` conta o saldo que sobrou só
   * nesses locais, para o erro dizer o motivo.
   *
   * `saldo_livre` e `saldo_bloqueado` existem porque o ERP não respeita o
   * local mandado quando ele está vazio: troca pelo que tem saldo. Medido no
   * 16718 (15 no GPT.04.02.1, bloqueado; 0 no ENTRADA): mandamos o ENTRADA,
   * o item foi gravado no GPT.04.02.1 e veio o ORA-20101.
   */
  async findDadosItem(
    codprod: number,
    codemp: number,
    quem: { nomeusu: string; codvend: number },
  ): Promise<{
    codvol: string | null;
    codlocal: number | null;
    bloqueados: number;
    saldo_livre: number | null;
    saldo_bloqueado: number | null;
  } | null> {
    const bloqueado = `(exists (
            select 1
              from TGFREG r
              join TGFITR i on i.CODREGRA = r.CODREGRA and i.ATIVO = 'S'
              join TGFCER c on c.CODREGRA = r.CODREGRA and c.ATIVO = 'S'
             where r.TIPO = 'R' and r.INSTPRINC = 'Local' and trim(r.INSTSEC) is null
               and e.CODLOCAL between i.CODINSTPRINC and nvl(i.CODINSTPRINCFIN, i.CODINSTPRINC)
               and ((c.TIPO = 'U' and c.CHAVE = (select max(u.CODUSU) from TSIUSU u
                                                  where upper(u.NOMEUSU) = upper(${sqlString(quem.nomeusu)})))
                 or (c.TIPO = 'V' and c.CHAVE = ${sqlInt(quem.codvend)})
                 or (c.TIPO = 'E' and c.CHAVE = e.CODEMP)
                 or c.TIPO = 'G'))
            or not exists (
            select 1
              from TGFLOC l
             where l.CODLOCAL = e.CODLOCAL
               and ${LOCAL_VENDA_LIBERADO}))`;
    return this.sankhya.queryFirst(
      `select p.CODVOL as codvol,
              (select min(e.CODLOCAL) keep (dense_rank first
                        order by e.ESTOQUE - nvl(e.RESERVADO, 0) desc)
                 from TGFEST e
                where e.CODPROD = p.CODPROD
                  and e.CODEMP = ${sqlInt(codemp)}
                  and not ${bloqueado}) as codlocal,
              (select count(*)
                 from TGFEST e
                where e.CODPROD = p.CODPROD
                  and e.CODEMP = ${sqlInt(codemp)}
                  and ${bloqueado}) as bloqueados,
              (select max(e.ESTOQUE - nvl(e.RESERVADO, 0))
                 from TGFEST e
                where e.CODPROD = p.CODPROD
                  and e.CODEMP = ${sqlInt(codemp)}
                  and not ${bloqueado}) as saldo_livre,
              (select sum(e.ESTOQUE - nvl(e.RESERVADO, 0))
                 from TGFEST e
                where e.CODPROD = p.CODPROD
                  and e.CODEMP = ${sqlInt(codemp)}
                  and ${bloqueado}) as saldo_bloqueado
         from TGFPRO p
        where p.CODPROD = ${sqlInt(codprod)}`,
    );
  }

  /**
   * Hora do banco antes de um incluirNota. Não o maior NUNOTA: a TGFCAB tem
   * notas de outras séries com número muito acima da sequência dos pedidos.
   */
  async findAgoraDoBanco(): Promise<string> {
    const r = await this.sankhya.queryFirst<{ agora: string }>(
      `select to_char(sysdate, 'YYYY-MM-DD HH24:MI:SS') as agora from dual`,
    );
    return String(r?.agora ?? '');
  }

  /**
   * Pedido que o incluirNota gravou depois de a API desistir de esperar.
   * Casa pelo que a API mandou: cliente, vendedor, TOP, usuário técnico e a
   * quantidade de itens, só entre as notas alteradas depois do marco.
   */
  async findPedidoRecemGravado(params: {
    desde: string;
    codparc: number;
    codvend: number;
    codtipoper: number;
    itens: number;
    usuario: string;
  }): Promise<number | null> {
    const r = await this.sankhya.queryFirst<{ nunota: number | null }>(
      `select max(c.NUNOTA) as nunota
         from TGFCAB c
        where c.DTALTER >= to_date(${sqlString(params.desde)}, 'YYYY-MM-DD HH24:MI:SS')
          and c.DTNEG >= trunc(sysdate) - 1
          and c.TIPMOV = 'P'
          and c.CODPARC = ${sqlInt(params.codparc)}
          and c.CODVEND = ${sqlInt(params.codvend)}
          and c.CODTIPOPER = ${sqlInt(params.codtipoper)}
          and c.CODUSU = (select max(u.CODUSU) from TSIUSU u
                           where upper(u.NOMEUSU) = upper(${sqlString(params.usuario)}))
          and (select count(*) from TGFITE i where i.NUNOTA = c.NUNOTA) = ${sqlInt(params.itens)}`,
    );
    return r?.nunota ? Number(r.nunota) : null;
  }

  /**
   * Versão vigente da TOP. A PK da TGFTOP é (CODTIPOPER, DHALTER) e a 1000 tem
   * 38 versões — o pedido precisa apontar para a atual.
   *
   * Buscado em tempo de execução de propósito: cravar a data no código faria a
   * gravação quebrar calada no dia em que alguém editar a TOP no ERP.
   */
  async findTopVigente(
    codtipoper: number,
  ): Promise<{ dhalter: string; descroper: string } | null> {
    return this.sankhya.queryFirst(
      `select to_char(max(t.DHALTER), 'DD/MM/YYYY HH24:MI:SS') as dhalter,
              max(t.DESCROPER) keep (dense_rank last order by t.DHALTER) as descroper
         from TGFTOP t
        where t.CODTIPOPER = ${sqlInt(codtipoper)} and t.ATIVO = 'S'`,
    );
  }

  /**
   * Meta e realizado do mês, calculados na hora.
   *
   * São as mesmas funções que o job `STP_INFGER_12_VENDASDIA` usa para
   * carregar a AD_INFGERVENDIA (por empresa, só as com AD_DESCANAVENDA = 'N').
   * Ler a tabela deixava o painel com o número da última carga — de ontem em
   * produção, de anos atrás na homologação, onde o job não roda. Ao vivo
   * custa ~0,5 s.
   *
   * As regras do ERP valem aqui também: "venda" é o faturado; "a faturar" é
   * pedido 1002 liberado (STATUSNOTA = 'L') e pendente nos últimos 30 dias.
   * Pedido recém-digitado, ainda aberto, não entra em nenhum dos dois — por
   * isso os pedidos do dia e do mês vão à parte, em qualquer status.
   */
  async findMetaVendedor(
    codvend: number,
    periodo?: PeriodoMes,
  ): Promise<MetaVendedor | null> {
    const cv = sqlInt(codvend);

    if (periodo) {
      const ano = sqlInt(periodo.ano);
      const mes = sqlInt(periodo.mes);
      const inicioIso = `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-01`;
      const inicio = `to_date(${sqlString(inicioIso)}, 'YYYY-MM-DD')`;
      const fim = `last_day(${inicio})`;
      const proximo = `add_months(${inicio}, 1)`;
      const pedidosNoMes = (campo: string) =>
        `(select ${campo} from TGFCAB c
           where c.CODVEND = a.codvend and c.TIPMOV = 'P'
             and c.DTNEG >= ${inicio} and c.DTNEG < ${proximo})`;

      // Mês fechado: as funções do ERP recebem o intervalo [1º dia, último dia]
      // do mês escolhido; métricas do dia corrente e fila "a faturar" ficam zeradas
      // para refletir apenas o mês filtrado.
      return this.sankhya.queryFirst<MetaVendedor>(
        `select a.codvend, a.apelido, a.meta_mes,
                0 as venda_dia,
                a.venda_mes,
                a.devolucao_mes,
                a.excedente_mes,
                0 as dias_restantes,
                0 as pedidos_faturar,
                0 as meta_dia,
                to_char(${fim}, 'YYYY-MM-DD') as datamov,
                to_char(sysdate, 'YYYY-MM-DD"T"HH24:MI:SS') as dt_atualizacao,
                0 as pedidos_hoje,
                0 as pedidos_hoje_valor,
                ${pedidosNoMes('count(*)')} as pedidos_mes,
                ${pedidosNoMes('nvl(sum(c.VLRNOTA), 0)')} as pedidos_mes_valor
           from (select v.CODVEND as codvend, max(v.APELIDO) as apelido,
                        sum(fc_meta_venda_mes_social(e.CODEMP, v.CODVEND, ${fim}, 'F')) as meta_mes,
                        sum(fc_valven_periodo_social(e.CODEMP, ${inicio}, ${fim}, v.CODVEND)) as venda_mes,
                        sum(fc_valdev_periodo_social(e.CODEMP, ${inicio}, ${fim}, v.CODVEND)) as devolucao_mes,
                        sum(fc_acum_vlrexcliq_social2(e.CODEMP, ${inicio}, ${fim}, v.CODVEND)) as excedente_mes
                   from TGFVEN v
                  cross join TSIEMP e
                  where v.CODVEND = ${cv} and nvl(e.AD_DESCANAVENDA, 'N') = 'N'
                  group by v.CODVEND) a`,
      );
    }

    const pedidos = (desde: string, campo: string) =>
      `(select ${campo} from TGFCAB c
         where c.CODVEND = a.codvend and c.TIPMOV = 'P' and c.DTNEG >= ${desde})`;

    // A fc_valped só conta a TOP 1002. O pedido do vendedor nasce na 1008
    // (orçamento B2B), enviado sem confirmar, e ficaria fora do realizado até
    // alguém convertê-lo; aqui entra o 1008 enviado (sem a marca de
    // rascunho) e ainda não convertido (sem TGFVAR), com a mesma janela e o
    // mesmo valor líquido da função.
    const orcamentosB2b = `(select nvl(sum(ite.VLRTOT - ite.VLRDESC - ite.VLRICMS
                 - nvl((select sum(din.VALOR) from TGFDIN din
                         where din.NUNOTA = ite.NUNOTA and din.SEQUENCIA = ite.SEQUENCIA
                           and din.CODIMP in (6, 7)), 0)), 0)
         from TGFCAB cab
         join TGFITE ite on ite.NUNOTA = cab.NUNOTA
         join TSIEMP e on e.CODEMP = cab.CODEMP and nvl(e.AD_DESCANAVENDA, 'N') = 'N'
        where cab.CODVEND = ${cv} and cab.CODTIPOPER = 1008 and cab.TIPMOV = 'P'
          and cab.STATUSNOTA in ('A', 'L') and cab.PENDENTE = 'S'
          and nvl(cab.AD_OFFLINE, 'N') <> 'S'
          and cab.DTNEG between trunc(sysdate) - 30 and trunc(sysdate) + 0.99999
          and not exists (select 1 from TGFVAR var where var.NUNOTAORIG = cab.NUNOTA))`;

    // Pedido do galpão (TOP 1116, "LISTAGEM GALPAO 01"): a fc_valped também o
    // deixa de fora, e o realizado caía quando a 1002 virava 1116 — medido no
    // 251 em 27/11: -7.050,20 pela 4013213. Aqui vai a mesma regra da função
    // (janela pela DTFATUR, status 2/5-9, sem TGFVAR, liberação pendente vale
    // 0), trocando só a TOP. Sem dupla contagem: nos 30 pendentes de 27/11,
    // nenhum item de 1116 repetia item de 1002 pendente do mesmo pedido.
    const galpao = `(select nvl(sum(case
                when nvl(ven.TIPVEND, 'V') in ('P', 'V', 'R')
                 and cab.CODTIPVENDA in (select p.CODTIPVENDA from AD_RELPARMTPV p
                                          where p.NURELPARM = 181)
                 and exists (select 1 from TSILIB l
                              where l.NUCHAVE = cab.NUNOTA and l.TABELA = 'TGFCAB'
                                and l.EVENTO = 1009
                                and (l.DHLIB is null or nvl(l.REPROVADO, 'N') = 'S'))
                then 0
                else ite.VLRTOT - ite.VLRDESC - ite.VLRICMS
                     - nvl((select sum(din.VALOR) from TGFDIN din
                             where din.NUNOTA = ite.NUNOTA and din.SEQUENCIA = ite.SEQUENCIA
                               and din.CODIMP in (6, 7)), 0)
              end), 0)
         from TGFCAB cab
         join TGFVEN ven on ven.CODVEND = cab.CODVEND
         join TGFITE ite on ite.NUNOTA = cab.NUNOTA
         join TSIEMP e on e.CODEMP = cab.CODEMP and nvl(e.AD_DESCANAVENDA, 'N') = 'N'
        where cab.CODVEND = ${cv} and cab.CODTIPOPER = 1116 and cab.TIPMOV = 'P'
          and cab.STATUSNOTA = 'L' and cab.PENDENTE = 'S'
          and cab.DTFATUR between trunc(sysdate) - 30 and trunc(sysdate) + 0.99999
          and trim(substr(fc_status_social(cab.NUNOTA), 1, 2)) in ('2', '5', '6', '7', '8', '9')
          and not exists (select 1 from TGFVAR var where var.NUNOTAORIG = cab.NUNOTA))`;

    return this.sankhya.queryFirst<MetaVendedor>(
      `select a.codvend, a.apelido, a.meta_mes, a.venda_dia, a.venda_mes,
              a.devolucao_mes, a.excedente_mes, a.dias_restantes,
              a.pedidos_faturar + ${orcamentosB2b} + ${galpao} as pedidos_faturar,
              decode(a.dias_restantes, 0, 0,
                     greatest(a.meta_mes - a.venda_mes, 0) / a.dias_restantes) as meta_dia,
              to_char(trunc(sysdate), 'YYYY-MM-DD') as datamov,
              to_char(sysdate, 'YYYY-MM-DD"T"HH24:MI:SS') as dt_atualizacao,
              ${pedidos('trunc(sysdate)', 'count(*)')} as pedidos_hoje,
              ${pedidos('trunc(sysdate)', 'nvl(sum(c.VLRNOTA), 0)')} as pedidos_hoje_valor,
              ${pedidos("trunc(sysdate, 'MM')", 'count(*)')} as pedidos_mes,
              ${pedidos("trunc(sysdate, 'MM')", 'nvl(sum(c.VLRNOTA), 0)')} as pedidos_mes_valor
         from (select v.CODVEND as codvend, max(v.APELIDO) as apelido,
                      sum(fc_meta_venda_mes_social(e.CODEMP, v.CODVEND, trunc(sysdate), 'F')) as meta_mes,
                      sum(fc_valven_periodo_social(e.CODEMP, trunc(sysdate), trunc(sysdate), v.CODVEND)) as venda_dia,
                      sum(fc_valven_periodo_social(e.CODEMP, trunc(sysdate, 'MM'), trunc(sysdate), v.CODVEND)) as venda_mes,
                      sum(fc_valdev_periodo_social(e.CODEMP, trunc(sysdate, 'MM'), trunc(sysdate), v.CODVEND)) as devolucao_mes,
                      sum(fc_acum_vlrexcliq_social2(e.CODEMP, trunc(sysdate, 'MM'), trunc(sysdate), v.CODVEND)) as excedente_mes,
                      sum(fc_valped_periodo_social(e.CODEMP, trunc(sysdate) - 30, trunc(sysdate), v.CODVEND)) as pedidos_faturar,
                      max(fc_dias_uteis_venda_social(e.CODEMP, trunc(sysdate, 'MM'), last_day(trunc(sysdate)), v.CODVEND)
                          - fc_dias_uteis_venda_social(e.CODEMP, trunc(sysdate, 'MM'), trunc(sysdate), v.CODVEND))
                        as dias_restantes
                 from TGFVEN v
                cross join TSIEMP e
                where v.CODVEND = ${cv} and nvl(e.AD_DESCANAVENDA, 'N') = 'N'
                group by v.CODVEND) a`,
    );
  }

  /**
   * Clientes da carteira sem check-in recente — alimenta "Checkups pendentes".
   */
  async findCheckupsPendentes(
    codvend: number,
    dias = 30,
    limit = 10,
  ): Promise<
    {
      codparc: number;
      nomeparc: string | null;
      ultimo_checkin: string | null;
    }[]
  > {
    return this.sankhya.query(
      `select p.CODPARC as codparc, p.NOMEPARC as nomeparc,
              max(c.DHCHK) as ultimo_checkin
         from TGFPAR p
         left join ${TABELA_CHECKIN} c
           on c.CODPARC = p.CODPARC and c.CODVEND = ${sqlInt(codvend)}
        where ${daCarteira('p', codvend)}
          and p.CLIENTE = 'S' and p.ATIVO = 'S'
        group by p.CODPARC, p.NOMEPARC
       having max(c.DHCHK) is null
           or max(c.DHCHK) < trunc(sysdate) - ${sqlInt(dias)}
        order by max(c.DHCHK) nulls first
        fetch first ${sqlInt(limit)} rows only`,
    );
  }

  /** Dados completos do cliente para o cabeçalho do PDF de orçamento. */
  async findClienteOrcamento(codparc: number): Promise<{
    codparc: number;
    razaosocial: string | null;
    nomeparc: string | null;
    cgc_cpf: string | null;
    identinscestad: string | null;
    email: string | null;
    emailnfe: string | null;
    tipo_logradouro: string | null;
    logradouro: string | null;
    numend: string | null;
    complemento: string | null;
    bairro: string | null;
    cidade: string | null;
    uf: string | null;
    cep: string | null;
    codparctransp: number | null;
    nometransp: string | null;
  } | null> {
    // TGFPAR não tem CODPARCTRANSP (ORA-00904); a transportadora padrão fica em
    // AD_CODPARCTRANSPSOCIAL (ou AD_CODTRANSPCIF).
    const transpCol =
      'coalesce(nullif(p.AD_CODPARCTRANSPSOCIAL, 0), nullif(p.AD_CODTRANSPCIF, 0))';
    return this.sankhya.queryFirst(
      `select p.CODPARC as codparc,
              p.RAZAOSOCIAL as razaosocial,
              p.NOMEPARC as nomeparc,
              p.CGC_CPF as cgc_cpf,
              p.IDENTINSCESTAD as identinscestad,
              p.EMAIL as email,
              p.EMAILNFE as emailnfe,
              e.TIPO as tipo_logradouro,
              e.NOMEEND as logradouro,
              p.NUMEND as numend,
              p.COMPLEMENTO as complemento,
              b.NOMEBAI as bairro,
              c.NOMECID as cidade,
              u.UF as uf,
              p.CEP as cep,
              ${transpCol} as codparctransp,
              t.NOMEPARC as nometransp
         from TGFPAR p
         left join TSIEND e on e.CODEND = p.CODEND
         left join TSIBAI b on b.CODBAI = p.CODBAI
         left join TSICID c on c.CODCID = p.CODCID
         left join TSIUFS u on u.CODUF = c.UF
         left join TGFPAR t on t.CODPARC = ${transpCol}
        where p.CODPARC = ${sqlInt(codparc)}`,
    );
  }

  /** Perfil do parceiro (TGFTPP.DESCRTIPPARC). Opcional: retorna null se não houver. */
  async findPerfilParceiro(codparc: number): Promise<string | null> {
    const r = await this.sankhya
      .queryFirst<{ perfil: string | null }>(
        `select tp.DESCRTIPPARC as perfil
           from TGFPAR p
           join TGFTPP tp on tp.CODTIPPARC = p.CODTIPPARC
          where p.CODPARC = ${sqlInt(codparc)}`,
      )
      .catch(() => null);
    return r?.perfil?.trim() || null;
  }

  /** Nome e e-mail do vendedor para o cabeçalho do orçamento. */
  async findVendedorOrcamento(codvend: number): Promise<{
    apelido: string | null;
    nome: string | null;
    email: string | null;
  } | null> {
    return this.sankhya.queryFirst(
      `select v.APELIDO as apelido,
              coalesce(v.APELIDO, u.NOMEUSUCPLT, u.NOMEUSU) as nome,
              coalesce(v.EMAIL, u.EMAIL) as email
         from TGFVEN v
         left join TSIUSU u on u.CODUSU = v.CODUSU
        where v.CODVEND = ${sqlInt(codvend)}`,
    );
  }

  /** Nome de uma transportadora pelo CODPARC. */
  async findTransportadoraNome(codparctransp: number): Promise<string | null> {
    const r = await this.sankhya.queryFirst<{ nomeparc: string | null }>(
      `select NOMEPARC as nomeparc from TGFPAR where CODPARC = ${sqlInt(codparctransp)}`,
    );
    return r?.nomeparc?.trim() || null;
  }

  /**
   * Lote de produtos com descrição, complemento (aplicação), marca, catálogo,
   * unidade padrão e preços (tabela + promoção) para montar o orçamento.
   */
  async findProdutosOrcamento(params: {
    codprods: number[];
    codemp: number;
    codtab: number | null;
    codparc?: number;
  }): Promise<
    {
      codprod: number;
      descrprod: string | null;
      compldesc: string | null;
      referencia: string | null;
      marca: string | null;
      codvol: string | null;
      preco: number | null;
      preco_promo: number | null;
    }[]
  > {
    const ids = [...new Set(params.codprods)].filter((n) => n > 0);
    if (!ids.length) return [];

    const preco =
      params.codtab === null
        ? 'null'
        : `SNK_PRECO(${sqlInt(params.codtab)}, b.CODPROD)`;

    // Quebra em lotes de 500 para nunca estourar o limite de 1000 itens do IN no Oracle.
    const resultado: {
      codprod: number;
      descrprod: string | null;
      compldesc: string | null;
      referencia: string | null;
      marca: string | null;
      codvol: string | null;
      preco: number | null;
      preco_promo: number | null;
    }[] = [];

    for (let i = 0; i < ids.length; i += 500) {
      const lote = ids.slice(i, i + 500).map(sqlInt).join(',');
      const linhas = await this.sankhya.query<{
        codprod: number;
        descrprod: string | null;
        compldesc: string | null;
        referencia: string | null;
        marca: string | null;
        codvol: string | null;
        preco: number | null;
        preco_promo: number | null;
      }>(
        `select b.CODPROD as codprod, b.DESCRPROD as descrprod,
                b.COMPLDESC as compldesc, b.REFERENCIA as referencia,
                b.MARCA as marca, b.CODVOL as codvol,
                ${preco} as preco,
                ${precoPromoSql({
                  codemp: params.codemp,
                  codtab: params.codtab,
                  codparc: params.codparc,
                })} as preco_promo
           from (select p.CODPROD, p.DESCRPROD, p.COMPLDESC, p.REFERENCIA,
                        p.MARCA, p.CODVOL, p.CODGRUPOPROD
                   from TGFPRO p
                  where p.CODPROD in (${lote})) b`,
      );
      resultado.push(...linhas);
    }

    return resultado;
  }
}

/** Ativo do parceiro: 'S' e 'N' filtram; 'todos' não. */
/**
 * Cliente da carteira. Vendedor e representante veem os clientes com o
 * CODVEND ou o CODASSESSOR deles — é como o ERP conta a carteira no job
 * STP_INFGER_12_VENDASDIA, e o representante costuma estar só no assessor
 * (LUCAS.VDC, 296: 0 clientes por CODVEND, 131 por CODASSESSOR). Promotor
 * vê todos, inclusive os sem vendedor e sem assessor.
 *
 * Promotor é quem tem TGFVEN.TIPVEND = 'P' ou, estando ativo, aparece como
 * TGFPAR.AD_PROMOTOR de algum cliente: o BENEVAL (414) é promotor de 1.092
 * clientes, mas está cadastrado como R.
 */
export function daCarteira(alias: string, codvend: number): string {
  const v = sqlInt(codvend);
  return (
    `(${alias}.CODVEND = ${v} or ${alias}.CODASSESSOR = ${v} or exists (select 1 from TGFVEN pv where pv.CODVEND = ${v}` +
    ` and (pv.TIPVEND = 'P' or (pv.ATIVO = 'S' and exists` +
    ` (select 1 from TGFPAR pp where pp.AD_PROMOTOR = ${v})))))`
  );
}

/**
 * Somente clientes diretamente vinculados ao vendedor/assessor/promotor,
 * sem expandir promotor para a base inteira. Usado pela carga offline do app.
 */
export function carteiraPropria(alias: string, codvend: number): string {
  const v = sqlInt(codvend);
  return `(${alias}.CODVEND = ${v} or ${alias}.CODASSESSOR = ${v} or ${alias}.AD_PROMOTOR = ${v})`;
}

/**
 * SQL de leitura do endereço atual do parceiro (`TGFPAR` + endereço/cidade/UF).
 * Aceita filtro extra (ex.: `daCarteira('p', codvend)`) para validar posse e
 * trazer o endereço na mesma ida ao ERP, sem cache.
 */
export function sqlEnderecoParceiro(
  codparc: number,
  filtroExtra?: string,
): string {
  const extra = filtroExtra ? ` and ${filtroExtra}` : '';
  return `select p.CODPARC as codparc, p.NOMEPARC as nomeparc,
                 p.LATITUDE as latitude, p.LONGITUDE as longitude,
                 e.TIPO as tipo, e.NOMEEND as logradouro, p.NUMEND as numend,
                 b.NOMEBAI as bairro, c.NOMECID as cidade, u.UF as uf,
                 p.CEP as cep
            from TGFPAR p
            left join TSIEND e on e.CODEND = p.CODEND
            left join TSIBAI b on b.CODBAI = p.CODBAI
            left join TSICID c on c.CODCID = p.CODCID
            left join TSIUFS u on u.CODUF = c.UF
           where p.CODPARC = ${sqlInt(codparc)}${extra}`;
}
