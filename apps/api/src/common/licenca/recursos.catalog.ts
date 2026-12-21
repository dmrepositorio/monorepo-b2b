import { PERMISSOES, type Perfil, type Permissao } from '../../modules/admin/permissions.catalog';

/**
 * Recursos que o fornecedor libera por instância (licenciamento).
 *
 * Ficam no código, como as permissões, porque cada recurso só significa algo
 * se houver rota, perfil, permissão ou job conferindo ele. A instância guarda
 * só a lista dos desligados: o que não está lá vale como ligado, para a
 * instância original (Social) continuar igual e um recurso novo nascer ligado.
 *
 * Recurso desligado corta para todo mundo, inclusive o admin: a permissão diz
 * quem pode usar; o recurso diz se a instância tem aquilo.
 */
export const RECURSOS = {
  ACESSO_VENDEDOR: 'acesso_vendedor',
  ACESSO_CLIENTE: 'acesso_cliente',
  FOTOS_SYNC: 'fotos_sync',
  PERSONALIZACAO: 'personalizacao',
  CATALOGO_PUBLICO: 'catalogo_publico',
  PAGAMENTO_ONLINE: 'pagamento_online',
  AGENTE_ORCAMENTO: 'agente_orcamento',
  FORCA_CAMPO: 'forca_campo',
  BUSCA_VEICULO: 'busca_veiculo',
  FRETE_CONECTORES: 'frete_conectores',
  METAS: 'metas',
} as const;

export type Recurso = (typeof RECURSOS)[keyof typeof RECURSOS];

export type DefinicaoRecurso = {
  chave: Recurso;
  nome: string;
  descricao: string;
  /** Contas deste perfil não entram nem usam a sessão com o recurso desligado. */
  perfis?: Perfil[];
  /** Rotas que exigem uma destas permissões respondem 403 com o recurso desligado. */
  permissoes?: Permissao[];
};

export const CATALOGO_RECURSOS: DefinicaoRecurso[] = [
  {
    chave: RECURSOS.ACESSO_VENDEDOR,
    nome: 'Acesso do vendedor',
    descricao: 'Login do vendedor, carteira de clientes, pedido pelo vendedor e orçamentos.',
    perfis: ['vendedor'],
  },
  {
    chave: RECURSOS.ACESSO_CLIENTE,
    nome: 'Acesso do cliente (B2B)',
    descricao: 'Login e auto-cadastro da empresa, pedido, financeiro e favoritos.',
    perfis: ['empresa'],
  },
  {
    chave: RECURSOS.FOTOS_SYNC,
    nome: 'Sincronismo de fotos',
    descricao: 'Cópia das fotos dos produtos do ERP para o armazenamento da loja.',
  },
  {
    chave: RECURSOS.PERSONALIZACAO,
    nome: 'Personalização',
    descricao: 'Marca, logo, cores, banners e páginas da loja.',
    permissoes: [PERMISSOES.ADMIN_BANNERS_GERENCIAR, PERMISSOES.ADMIN_PAGINAS_GERENCIAR],
  },
  {
    chave: RECURSOS.CATALOGO_PUBLICO,
    nome: 'Catálogo público',
    descricao: 'Ver os produtos sem login, sem preço e sem saldo.',
  },
  {
    chave: RECURSOS.PAGAMENTO_ONLINE,
    nome: 'Pagamento online',
    descricao: 'Mercado Pago no pedido da empresa: cartão, PIX e boleto.',
  },
  {
    chave: RECURSOS.AGENTE_ORCAMENTO,
    nome: 'Agente de orçamento (IA)',
    descricao: 'Lê o pedido ou a planilha colada e monta os itens do orçamento.',
    permissoes: [PERMISSOES.ORCAMENTO_AGENTE_USAR],
  },
  {
    chave: RECURSOS.FORCA_CAMPO,
    nome: 'Força de campo',
    descricao: 'Agenda de visitas, check-in com foto e ficha de cadastro de visita.',
    permissoes: [
      PERMISSOES.AGENDA_VER,
      PERMISSOES.AGENDA_EDITAR,
      PERMISSOES.CHECKIN_VER,
      PERMISSOES.CHECKIN_REGISTRAR,
      PERMISSOES.CADASTRO_VISITA_VER,
      PERMISSOES.CADASTRO_VISITA_CRIAR,
      PERMISSOES.ADMIN_CHECKINS_VER,
      PERMISSOES.ADMIN_FICHAS_VER,
    ],
  },
  {
    chave: RECURSOS.BUSCA_VEICULO,
    nome: 'Busca por veículo e placa',
    descricao: 'Montadora, modelo e placa para achar peças (autopeças).',
  },
  {
    chave: RECURSOS.FRETE_CONECTORES,
    nome: 'Frete por conectores',
    descricao: 'Cotação de frete pelo Melhor Envio e pelo SuperFrete.',
  },
  {
    chave: RECURSOS.METAS,
    nome: 'Metas e relatórios',
    descricao: 'Metas e resumo de vendas do vendedor.',
  },
];

export const TODOS_RECURSOS: Recurso[] = CATALOGO_RECURSOS.map((r) => r.chave);

export function ehRecurso(valor: unknown): valor is Recurso {
  return typeof valor === 'string' && (TODOS_RECURSOS as string[]).includes(valor);
}

/** Recursos desligados que cortam o perfil. */
export function recursosDoPerfil(perfil: Perfil): Recurso[] {
  return CATALOGO_RECURSOS.filter((r) => r.perfis?.includes(perfil)).map((r) => r.chave);
}

/** Recurso dono da permissão, se houver. */
export function recursoDaPermissao(permissao: Permissao): Recurso | null {
  return CATALOGO_RECURSOS.find((r) => r.permissoes?.includes(permissao))?.chave ?? null;
}
