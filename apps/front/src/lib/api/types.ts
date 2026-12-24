/** Envelope de sucesso da API Nest — sempre desembrulhar `data`. */
export type ApiSuccess<T> = {
  status: 'success';
  data: T;
};

/**
 * Erro da API. Validação sai 412; `error` é string OU mapa de campo.
 * Use `normalizeError` em unwrap.ts para tratar os dois no mesmo tipo.
 */
export type ApiErrorBody = {
  status: string;
  trace_id?: string;
  show?: boolean;
  error: string | Record<string, string[]>;
};

export type FieldErrors = Record<string, string[]>;

/** Produto na listagem. `preco`, `codtab` e `disponivel` só existem com sessão. */
export type Produto = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  marca: string | null;
  unidade: string | null;
  /** Ausente no catálogo público. Não inventar 0 (0 significa sem estoque). */
  disponivel?: number;
  agrupamento_minimo: number | null;
  /** Nulo em ~66% dos produtos — é o caso comum, não o erro. */
  imagem: string | null;
  /** Ausente no catálogo público. Não mockar. Na promoção, já é o promocional. */
  preco?: number | null;
  /** Preço de tabela quando há promoção (para riscar); nulo fora dela. */
  preco_original?: number | null;
  codtab?: number | null;
  /**
   * Unidades de venda (TGFVOA). A padrão vem sempre (fator 1); os campos
   * acima são os dela. Preço e saldo já convertidos para cada unidade.
   */
  unidades?: UnidadeVenda[];
};

export type UnidadeVenda = {
  codvol: string;
  descricao: string | null;
  /** Quantas unidades padrão cabem em 1 desta. */
  fator: number;
  multiplicador: number;
  /** Múltiplo de venda nesta unidade (o `agrupamento_minimo` dela). */
  passo: number;
  padrao: boolean;
  preco?: number | null;
  preco_original?: number | null;
  /** Ausente no catálogo público. */
  disponivel?: number;
};

export type EstoqueLocal = {
  codemp: number;
  empresa: string | null;
  codlocal: number;
  local: string | null;
  estoque: number;
  reservado: number;
  disponivel: number;
  atualizado_em: string | null;
};

export type ProdutoGrupo = {
  codigo: number;
  descricao: string | null;
};

/**
 * Medidas do cadastro do ERP. As chaves vêm sempre, mesmo nulas: a tela mostra
 * os rótulos em todo produto, para o cliente ver que o campo existe e está sem
 * preenchimento — e não achar que a peça não tem peso.
 */
export type DimensoesProduto = {
  altura_mm: number | null;
  largura_mm: number | null;
  espessura_mm: number | null;
  peso_bruto_kg: number | null;
  peso_liquido_kg: number | null;
};

export type ProdutoDetalhe = Produto & {
  dimensoes?: DimensoesProduto;
  imagens: string[];
  /** Ausente no catálogo público. */
  estoque_por_local?: EstoqueLocal[];
  grupo: ProdutoGrupo | null;
  /**
   * Texto do ERP, um registro por linha (`\r`). Parsear com
   * `parseAplicacoes` — a API não devolve a tabela pronta.
   */
  caracteristicas: string | null;
  complemento?: string | null;
  ncm?: string | null;
};

export type ListaProdutos = {
  proximo: number | null;
  produtos: Produto[];
  codtab?: number | null;
};

export type Empresa = {
  codemp: number;
  nome: string | null;
  razao_social: string | null;
  cnpj: string | null;
};

export type ListaEmpresas = {
  empresas: Empresa[];
};

/**
 * Categoria de peça (GRAU 2). `codigos` é plural de propósito: o mesmo
 * nome existe em várias linhas (leve/pesada/moto) e a busca aceita um
 * código por vez.
 */
export type Categoria = {
  nome: string;
  codigo: number;
  codigos: number[];
};

export type ListaCategorias = {
  grau: number;
  categorias: Categoria[];
};

export type PedidoItem = {
  sequencia: number;
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  quantidade: number;
  /** Líquido: já com o preço ajustado pelo vendedor ou a promoção abatida. */
  valor_unitario: number;
  /** Líquido, como `valor_unitario`. */
  valor_total: number;
  /** Preço do ERP por unidade do item (tabela do cliente + juro da negociação). */
  preco_base: number;
  desconto_percentual: number;
  unidade: string | null;
};

export type Pedido = {
  /** Só na resposta do `/confirmar`, quando a negociação é Pix. */
  pix?: CobrancaPix | null;
  nunota: number;
  numnota: number | null;
  dtneg: string | null;
  codparc: number;
  nomeparc: string | null;
  valor: number;
  status: string | null;
  status_desc: string | null;
  pendente: boolean;
  rascunho: boolean;
  codtipoper?: number | null;
  codemp?: number;
  codvend?: number;
  /** Quantas linhas o pedido tem. Só vem na listagem; nulo no detalhe. */
  qtd_itens?: number | null;
  itens?: PedidoItem[];
  duplicado?: boolean;
  /** Revisão gravada no servidor para o uuid do rascunho (quando retornada por POST /orders). */
  revisao?: number;
  avisos?: string[];
  bloqueado?: boolean;
  cgc_cpf?: string | null;
  /** Só no detalhe: o cabeçalho completo do pedido no ERP. */
  frete?: {
    valor: number;
    /** C a Social paga, F o cliente paga, S sem frete, R retira. */
    cif_fob: string | null;
    cif_fob_desc: string | null;
    tipfrete: string | null;
  };
  pagamento?: { codtipvenda: number; descricao: string | null } | null;
  transportadora?: { codparc: number; nome: string | null } | null;
  redespacho?: { codparc: number; nome: string | null } | null;
  desconto?: number;
  observacao?: string | null;
  /** Meio de pagamento online vinculado ao rascunho (quando retornado pela API). */
  pagamento_online?: MeioPagamentoOnline | null;
  /** Verdadeiro quando o pedido foi criado em modo teste (nunota negativo, não enviado ao ERP). */
  teste?: boolean;
};

export type Negociacao = {
  codtipvenda: number;
  descricao: string;
  do_vendedor: boolean;
  /** Exige cobrança Pix antes de confirmar (regra do ERP). */
  pix: boolean;
  /**
   * % que o ERP soma ao preço de tabela nesta negociação: o preço do catálogo
   * é sem ele; o pedido sai com `preco × (1 + juro_no_preco/100)`.
   */
  juro_no_preco: number;
  /** % de desconto por item que o ERP aceita sem liberação. */
  desconto_maximo: number;
  /** Teto (R$) do total do pedido quando o vendedor aumenta preço. */
  valor_maximo: number | null;
};

/** Opção de entrega da cidade do cliente, com o frete calculado pelo ERP. */
export type OpcaoEntrega = {
  codparc: number;
  nome: string;
  descricao: string | null;
  /** RS retirar na Social, FS Social-Redespacho, TE terceirizada. */
  tipo: string;
  vlrfrete: number;
  /** C a Social paga, F o cliente paga, S/R sem frete. */
  cif_fob: string | null;
  /** Pedido a partir do qual a transportadora vira CIF (0 = sem mínimo). */
  minimo_cif: number;
  /** É a transportadora do cadastro do cliente. */
  padrao: boolean;
};

export type CobrancaPix = {
  nunota: number;
  valor: number | null;
  copia_e_cola: string | null;
  expira_em: string | null;
  pago_em: string | null;
  situacao: 'pago' | 'aguardando' | 'expirado';
};

/** Meios aceitos no pagamento online via Mercado Pago. */
export type MeioPagamentoOnline = 'cartao' | 'pix' | 'boleto';

/** Resposta de `GET /api/payments/mercadopago/config` (PR #93). */
export type ConfigMercadoPago = {
  public_key: string | null;
  meios: {
    cartao: boolean;
    pix: boolean;
    boleto: boolean;
  };
  teste?: boolean;
};

/** Status retornados pelo Mercado Pago / PR #93 (em minúsculas). */
export type StatusPagamentoMercadoPago =
  | 'approved'
  | 'pending'
  | 'in_process'
  | 'authorized'
  | 'rejected'
  | 'cancelled'
  | 'expired'
  | 'refunded'
  | 'charged_back'
  | 'in_mediation'
  | 'failed'
  | 'creating'
  | (string & {});

/** Dados tokenizados do cartão gerados pelo Secure Fields (enviados planos no DTO). */
export type PagamentoMercadoPagoCartaoPayload = {
  token: string;
  payment_method_id: string;
  issuer_id?: string;
  installments: number;
};

/** Body aceito por `POST /api/payments/mercadopago` (`CriarPagamentoMercadoPagoDto`, PR #93). */
export type CriarPagamentoMercadoPagoPayload = {
  nunota: number;
  metodo: MeioPagamentoOnline;
  token?: string;
  payment_method_id?: string;
  issuer_id?: string;
  installments?: number;
};

export type PagamentoMercadoPagoPix = {
  qr_code: string | null;
  qr_code_base64: string | null;
  expira_em: string | null;
};

export type PagamentoMercadoPagoBoleto = {
  url: string | null;
  linha_digitavel: string | null;
  expira_em: string | null;
};

/** Resposta de `POST /api/payments/mercadopago` e `GET /api/payments/mercadopago/:id` (PR #93). */
export type PagamentoMercadoPago = {
  id: number;
  mp_payment_id: string | null;
  nunota: number;
  metodo: MeioPagamentoOnline;
  status: StatusPagamentoMercadoPago;
  status_detail: string | null;
  valor: number;
  parcelas: number;
  payment_method_id: string | null;
  pedido_confirmado: boolean;
  expira_em: string | null;
  aprovado_em: string | null;
  created_at: string;
  pix: PagamentoMercadoPagoPix | null;
  boleto: PagamentoMercadoPagoBoleto | null;
  teste?: boolean;
};

/** Resposta de `GET /api/payments/mercadopago/orders/:nunota` (PR #93). */
export type PagamentosPedidoMercadoPago = {
  nunota: number;
  status_pedido: string | null;
  pedido_confirmado: boolean;
  confirmado_erp_em: string | null;
  ultimo_pagamento: PagamentoMercadoPago | null;
  pagamentos: PagamentoMercadoPago[];
  teste?: boolean;
};

export type EnderecoSessao = {
  cep: string | null;
  codcid: number | null;
  codend: number | null;
  codbai: number | null;
  numend: string | null;
  complemento: string | null;
};

/** O que o vendedor vê ao escolher o cliente (`/customers/:codparc/situacao`). */
export type SituacaoCliente = {
  situacao: string | null;
  /** Situação diferente de NORMAL. Só aviso: o pedido segue. */
  bloqueado: boolean;
  /** Null quando o ERP não deixou ler. */
  credito: number | null;
  cidade_uf: string | null;
};

export type ClienteSessao = {
  codparc: number;
  nomeparc: string | null;
  razaosocial: string | null;
  cgc_cpf: string | null;
  email: string | null;
  telefone: string | null;
  tippessoa?: string | null;
  identinscestad?: string | null;
  ativo?: boolean;
  cliente?: boolean;
  fornecedor?: boolean;
  codvend: number | null;
  codtab: number | null;
  codreg?: number | null;
  endereco?: EnderecoSessao;
  /** Vem junto quando o vendedor escolhe o cliente (atendimento). */
  situacao?: SituacaoCliente;
};

export type EmpresaSessao = {
  codemp: number;
  codtabcalc?: number;
  cgc: string | null;
  nomefantasia: string | null;
  razaosocial: string | null;
};

/**
 * `usuario` devolvido pelo login B2B. É de onde saem `codparc`, `codvend`
 * e `codemp` — `/gateway/me` não traz o parceiro.
 */
export type UsuarioSessao = {
  codusu?: number;
  nomeusu: string | null;
  nomeusucplt: string | null;
  email: string | null;
  codvend: number;
  perfil?: {
    perfil_desc: string;
    perfil_valor: string;
  };
  perfil_acesso?: string;
  permissoes?: string[];
  empresa: EmpresaSessao;
  customer: ClienteSessao | null;
};

export type LoginSucesso = {
  autorizado: true;
  token: string;
  usuario: UsuarioSessao;
};

export type LoginRecusado = {
  autorizado: false;
  motivo: string;
};

export type LoginApiResponse = LoginSucesso | LoginRecusado;

/** Resultado de `login()` no front — o token nunca chega no browser. */
export type LoginResult =
  | { autorizado: true; usuario: UsuarioSessao }
  | { autorizado: false; motivo: string };

export type Aplicacao = {
  montadora: string | null;
  veiculo: string | null;
  motor: string | null;
  modeloMotor: string | null;
  valvulas: string | null;
  combustivel: string | null;
  turbo: boolean | null;
  anoInicial: number | null;
  anoFinal: number | null;
};

/** Cliente no detalhe: o endereço vem com os nomes, não só as chaves. */
export type ClienteDetalhe = ClienteSessao & {
  endereco?: EnderecoSessao & {
    logradouro?: string | null;
    bairro?: string | null;
    cidade?: string | null;
    uf?: string | null;
    referencia?: string | null;
  };
};

export type EnderecoCep = {
  cep: string;
  logradouro: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
};

/**
 * Endereço de entrega do parceiro (`/customers/:codparc/enderecos`). O
 * primeiro é sempre o do cadastro (`codcontato` nulo); os demais são os
 * salvos para entrega, todos na UF do parceiro.
 */
export type EnderecoEntrega = {
  codcontato: number | null;
  descricao: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  codcid: number | null;
  cidade: string | null;
  uf: string | null;
};

/** Cidades da UF do parceiro (`/customers/:codparc/cidades`). */
export type CidadesUf = {
  uf: string;
  cidades: { codcid: number; nome: string }[];
};

/**
 * Pedido principal validado (`/orders/:nunota/principal`): o complemento
 * herda dele o endereço de entrega e a transportadora.
 */
export type PedidoPrincipal = {
  nunota: number;
  codcontato_entrega: number | null;
  endereco_entrega: string | null;
  cidade_entrega: string | null;
  codparctransp: number | null;
  nometransp: string | null;
  /** Forma de pagamento do principal: o complemento sai na mesma. */
  codtipvenda: number;
  pagamento: string | null;
};

export type MetaVendedor = {
  tem_meta: boolean;
  meta_mes: number | null;
  realizado_mes: number | null;
  percentual?: number | null;
  falta?: number | null;
  meta_dia?: number;
  venda_dia?: number;
  dias_restantes?: number;
  venda_mes?: number;
  pedidos_faturar?: number;
  devolucao_mes?: number;
  /**
   * "Donos MC" do ERP da Social (excedente líquido do mês). Null pela API
   * Gateway, que não tem o dado: a linha some.
   */
  excedente_mes?: number | null;
  datamov?: string | null;
  atualizado_em?: string | null;
  /** Pedidos digitados em qualquer status (o ERP só conta o liberado). */
  pedidos_hoje?: number;
  pedidos_hoje_valor?: number;
  pedidos_mes?: number;
  pedidos_mes_valor?: number;
};

export type PendenciaVendedor = {
  title: string;
  subtitle: string;
  codparc?: number;
  visit_id?: number;
};

export type ResumoVendedor = {
  visitas_agendadas: number;
  meta: MetaVendedor;
  checkups_pendentes: PendenciaVendedor[];
  followups_pendentes: PendenciaVendedor[];
};

export type OrcamentoItem = {
  seq: number;
  codprod: number;
  marca: string | null;
  codigo_catalogo: string | null;
  descricao_resumida: string;
  descricao_complementar: string | null;
  unidade: string;
  quantidade: number;
  valor_unitario: number;
  valor_desconto: number;
  valor_com_desconto: number;
  valor_total: number;
  imagem_url: string | null;
};

export type OrcamentoResumo = {
  id: number;
  codvend: number;
  vendedor_nome: string | null;
  codemp: number;
  codparc: number;
  cliente_razao_social: string | null;
  cliente_nome: string | null;
  cliente_cnpj: string | null;
  prazo_venda: string | null;
  total_itens: number;
  total_pecas: number;
  valor_total: number;
  created_at: string;
};

export type OrcamentoDetalhe = OrcamentoResumo & {
  vendedor_email: string | null;
  cliente_ie: string | null;
  cliente_email: string | null;
  cliente_perfil: string | null;
  cliente_endereco: string | null;
  codtipvenda: number | null;
  codcontato_entrega: number | null;
  cidade_entrega: string | null;
  codparctransp: number | null;
  transportadora: string | null;
  tipo_frete: string | null;
  observacao: string | null;
  valor_produtos: number;
  valor_desconto: number;
  valor_com_desconto: number;
  valor_frete: number;
  despesas_acessorias: number;
  valor_icms_st: number;
  itens: OrcamentoItem[];
};

/** Título a receber em aberto (`GET /customers/:codparc/titulos`). Datas AAAA-MM-DD. */
export type TituloAberto = {
  codigo: number;
  numero_nota: number | null;
  /** NUNOTA da nota de origem (liga o título ao DANFE). */
  nota_codigo: number | null;
  parcela: number | null;
  empresa: string | null;
  emissao: string | null;
  vencimento: string | null;
  valor: number;
  vencido: boolean;
  dias_atraso: number;
  linha_digitavel: string | null;
  codigo_barras: string | null;
  boleto: boolean;
};

export type TitulosCliente = {
  titulos: TituloAberto[];
  quantidade: number;
  total_aberto: number;
  total_vencido: number;
};

/** NF-e do cliente (`GET /customers/:codparc/notas`). */
export type NotaCliente = {
  codigo: number;
  numero: number | null;
  serie: string | null;
  empresa: string | null;
  emissao: string | null;
  valor: number;
  operacao: string | null;
  vendedor: string | null;
  chave: string | null;
  danfe: boolean;
};

export type NotasCliente = {
  notas: NotaCliente[];
  pagina: number;
  tem_mais: boolean;
  total: number;
  /** Período lido, em meses, a partir de `desde` (AAAA-MM-DD). */
  meses: number;
  desde: string;
  /** O período tinha mais notas do que o teto lido do ERP. */
  incompleto: boolean;
};
