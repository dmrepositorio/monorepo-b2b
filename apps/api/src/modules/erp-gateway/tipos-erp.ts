/**
 * Tipos do ERP no formato que o B2B usa (app, painel e loja).
 *
 * Vieram do antigo SankhyaRepository (acesso por JSESSIONID, removido no
 * corte para a API Gateway). Os serviços do Gateway montam estes objetos a
 * partir do REST /v1 e do loadRecords.
 */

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
 * Um check-in no formato que o app e o painel conhecem. Hoje vem da tabela
 * `checkins` do B2B (ver CheckinStore); o formato é o da antiga AD_CHECKINB2B.
 */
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
