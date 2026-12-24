/**
 * O que existe para liberar ou bloquear no app.
 *
 * Fica no código, e não no banco, porque cada chave só significa alguma coisa
 * se houver uma rota exigindo ela — catálogo em tabela viraria uma lista de
 * nomes que ninguém confere, e permissão inventada no painel não bloquearia
 * nada. Aqui o `@RequirePermission` quebra o build se a chave não existir.
 *
 * O painel monta os checkboxes a partir de `CATALOGO_PERMISSOES`, então área e
 * descrição são texto de tela: mudar aqui muda o painel.
 */
export const PERMISSOES = {
  CATALOGO_VER: 'catalogo.ver',
  CLIENTES_VER: 'clientes.ver',
  CLIENTES_EDITAR: 'clientes.editar',
  PEDIDOS_VER: 'pedidos.ver',
  PEDIDOS_CRIAR: 'pedidos.criar',
  AGENDA_VER: 'agenda.ver',
  AGENDA_EDITAR: 'agenda.editar',
  CHECKIN_VER: 'checkin.ver',
  CHECKIN_REGISTRAR: 'checkin.registrar',
  CADASTRO_VISITA_VER: 'cadastro_visita.ver',
  CADASTRO_VISITA_CRIAR: 'cadastro_visita.criar',
  DASHBOARD_VER: 'dashboard.ver',
  NEGOCIACOES_VER: 'negociacoes.ver',
  ORCAMENTO_AGENTE_USAR: 'orcamento.agente.usar',
  ADMIN_USUARIOS_VER: 'admin.usuarios.ver',
  ADMIN_USUARIOS_GERENCIAR: 'admin.usuarios.gerenciar',
  ADMIN_CHECKINS_VER: 'admin.checkins.ver',
  ADMIN_FICHAS_VER: 'admin.fichas.ver',
  ADMIN_CATALOGO_GERENCIAR: 'admin.catalogo.gerenciar',
  ADMIN_BANNERS_GERENCIAR: 'admin.banners.gerenciar',
  ADMIN_CONFIG_GERENCIAR: 'admin.config.gerenciar',
  ADMIN_MAILING_VER: 'admin.mailing.ver',
  ADMIN_EXCLUSAO_DADOS_VER: 'admin.exclusao_dados.ver',
  ADMIN_PAGINAS_GERENCIAR: 'admin.paginas.gerenciar',
  ADMIN_METAS_GERENCIAR: 'admin.metas.gerenciar',
  ADMIN_INDICADORES_VER: 'admin.indicadores.ver',
} as const;

export type Permissao = (typeof PERMISSOES)[keyof typeof PERMISSOES];

export const CATALOGO_PERMISSOES: {
  area: string;
  itens: { chave: Permissao; descricao: string }[];
}[] = [
  {
    area: 'Catálogo',
    itens: [
      {
        chave: PERMISSOES.CATALOGO_VER,
        descricao: 'Ver produtos, preços e a carga offline',
      },
    ],
  },
  {
    area: 'Clientes',
    itens: [
      { chave: PERMISSOES.CLIENTES_VER, descricao: 'Ver a carteira de clientes' },
      {
        chave: PERMISSOES.CLIENTES_EDITAR,
        descricao: 'Cadastrar e alterar cliente',
      },
    ],
  },
  {
    area: 'Pedidos',
    itens: [
      { chave: PERMISSOES.PEDIDOS_VER, descricao: 'Ver pedidos' },
      {
        chave: PERMISSOES.PEDIDOS_CRIAR,
        descricao: 'Montar, alterar e confirmar pedido',
      },
    ],
  },
  {
    area: 'Agenda',
    itens: [
      { chave: PERMISSOES.AGENDA_VER, descricao: 'Ver a agenda de visitas' },
      { chave: PERMISSOES.AGENDA_EDITAR, descricao: 'Marcar e desmarcar visita' },
    ],
  },
  {
    area: 'Check-in',
    itens: [
      { chave: PERMISSOES.CHECKIN_VER, descricao: 'Ver o histórico de check-ins' },
      {
        chave: PERMISSOES.CHECKIN_REGISTRAR,
        descricao: 'Registrar check-in com foto',
      },
    ],
  },
  {
    area: 'Cadastro de visita',
    itens: [
      {
        chave: PERMISSOES.CADASTRO_VISITA_VER,
        descricao: 'Ver as fichas que já enviou',
      },
      { chave: PERMISSOES.CADASTRO_VISITA_CRIAR, descricao: 'Enviar ficha nova' },
    ],
  },
  {
    area: 'Painéis',
    itens: [
      { chave: PERMISSOES.DASHBOARD_VER, descricao: 'Ver metas e faturamento' },
      { chave: PERMISSOES.NEGOCIACOES_VER, descricao: 'Ver negociações' },
    ],
  },
  {
    area: 'Orçamento',
    itens: [
      {
        chave: PERMISSOES.ORCAMENTO_AGENTE_USAR,
        descricao: 'Usar o agente que monta a lista de preços de um pedido',
      },
    ],
  },
  {
    area: 'Painel admin (menus)',
    itens: [
      { chave: PERMISSOES.ADMIN_USUARIOS_VER, descricao: 'Ver usuários' },
      {
        chave: PERMISSOES.ADMIN_USUARIOS_GERENCIAR,
        descricao: 'Criar usuário e mudar permissões',
      },
      {
        chave: PERMISSOES.ADMIN_CHECKINS_VER,
        descricao: 'Ver check-ins e fotos de todos os vendedores',
      },
      {
        chave: PERMISSOES.ADMIN_FICHAS_VER,
        descricao: 'Ver as fichas de visita de todos os vendedores',
      },
      {
        chave: PERMISSOES.ADMIN_CATALOGO_GERENCIAR,
        descricao: 'Sincronizar o índice de fotos do catálogo',
      },
      {
        chave: PERMISSOES.ADMIN_BANNERS_GERENCIAR,
        descricao: 'Cadastrar e ordenar os banners da vitrine',
      },
      {
        chave: PERMISSOES.ADMIN_CONFIG_GERENCIAR,
        descricao: 'Alterar a marca, o contato e o frete da loja',
      },
      {
        chave: PERMISSOES.ADMIN_MAILING_VER,
        descricao: 'Ver quem se cadastrou na newsletter',
      },
      {
        chave: PERMISSOES.ADMIN_EXCLUSAO_DADOS_VER,
        descricao: 'Ver e concluir os pedidos de exclusão de dados',
      },
      {
        chave: PERMISSOES.ADMIN_PAGINAS_GERENCIAR,
        descricao: 'Criar e editar as páginas da loja (privacidade etc.)',
      },
      {
        chave: PERMISSOES.ADMIN_METAS_GERENCIAR,
        descricao: 'Criar e alterar as metas dos vendedores no Sankhya',
      },
      {
        chave: PERMISSOES.ADMIN_INDICADORES_VER,
        descricao: 'Ver vendas, pedidos e rankings da empresa no Início',
      },
    ],
  },
];

export const PERFIS = ['admin', 'supervisor', 'vendedor', 'empresa'] as const;
export type Perfil = (typeof PERFIS)[number];

/**
 * O que cada perfil ganha marcado na criação da conta.
 *
 * É só o ponto de partida: depois disso o painel marca e desmarca por usuário,
 * e o que vale é `user_permissions`. Mudar um conjunto aqui não mexe em quem
 * já está cadastrado.
 *
 * `supervisor` é o responsável no cliente: cuida de usuários, vendedores e da
 * loja. Licença e credenciais de integração são só do admin (`@SomenteAdmin`).
 *
 * `admin` fica vazio de propósito — ele não depende de linha nenhuma, o guard
 * libera pelo papel. Assim não existe o cenário de o último admin se trancar
 * para fora desmarcando a própria permissão.
 */
export const PERMISSOES_DO_PERFIL: Record<Perfil, Permissao[]> = {
  admin: [],
  supervisor: [
    PERMISSOES.CATALOGO_VER,
    PERMISSOES.CLIENTES_VER,
    PERMISSOES.PEDIDOS_VER,
    PERMISSOES.AGENDA_VER,
    PERMISSOES.CHECKIN_VER,
    PERMISSOES.CADASTRO_VISITA_VER,
    PERMISSOES.DASHBOARD_VER,
    PERMISSOES.NEGOCIACOES_VER,
    PERMISSOES.ORCAMENTO_AGENTE_USAR,
    PERMISSOES.ADMIN_USUARIOS_VER,
    PERMISSOES.ADMIN_USUARIOS_GERENCIAR,
    PERMISSOES.ADMIN_CHECKINS_VER,
    PERMISSOES.ADMIN_FICHAS_VER,
    PERMISSOES.ADMIN_CATALOGO_GERENCIAR,
    PERMISSOES.ADMIN_BANNERS_GERENCIAR,
    PERMISSOES.ADMIN_CONFIG_GERENCIAR,
    PERMISSOES.ADMIN_MAILING_VER,
    PERMISSOES.ADMIN_EXCLUSAO_DADOS_VER,
    PERMISSOES.ADMIN_PAGINAS_GERENCIAR,
    PERMISSOES.ADMIN_METAS_GERENCIAR,
    PERMISSOES.ADMIN_INDICADORES_VER,
  ],
  vendedor: [
    PERMISSOES.CATALOGO_VER,
    PERMISSOES.CLIENTES_VER,
    PERMISSOES.CLIENTES_EDITAR,
    PERMISSOES.PEDIDOS_VER,
    PERMISSOES.PEDIDOS_CRIAR,
    PERMISSOES.AGENDA_VER,
    PERMISSOES.AGENDA_EDITAR,
    PERMISSOES.CHECKIN_VER,
    PERMISSOES.CHECKIN_REGISTRAR,
    PERMISSOES.CADASTRO_VISITA_VER,
    PERMISSOES.CADASTRO_VISITA_CRIAR,
    PERMISSOES.DASHBOARD_VER,
    PERMISSOES.NEGOCIACOES_VER,
    PERMISSOES.ORCAMENTO_AGENTE_USAR,
  ],
  empresa: [
    PERMISSOES.CATALOGO_VER,
    PERMISSOES.CLIENTES_VER,
    PERMISSOES.PEDIDOS_VER,
    PERMISSOES.PEDIDOS_CRIAR,
    PERMISSOES.DASHBOARD_VER,
    PERMISSOES.NEGOCIACOES_VER,
  ],
};

/** Todas as chaves, para validar o que o painel manda. */
export const TODAS_PERMISSOES: Permissao[] = CATALOGO_PERMISSOES.flatMap((g) =>
  g.itens.map((i) => i.chave),
);
