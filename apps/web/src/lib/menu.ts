/**
 * Menu lateral do painel e a permissão que libera cada item.
 *
 * As chaves são as mesmas que a API exige nas rotas de cada tela
 * (`permissions.catalog.ts`): esconder aqui só evita o clique que daria
 * "Seu acesso não inclui…". Perfil `admin` vê tudo, como no guard da API.
 */
type ItemMenu = {
  to: string;
  label: string;
  icone: string;
  end?: boolean;
  permissao?: string;
};

export const MENU_PAINEL: ItemMenu[] = [
  { to: '/painel', label: 'Início', icone: '⌂', end: true },
  { to: '/usuarios', label: 'Usuários', icone: '◎', permissao: 'admin.usuarios.ver' },
  { to: '/vendedores', label: 'Vendedores', icone: '◈', permissao: 'admin.usuarios.ver' },
  { to: '/metas', label: 'Metas', icone: '◔', permissao: 'admin.usuarios.ver' },
  { to: '/checkins', label: 'Check-ins', icone: '⌖', permissao: 'admin.checkins.ver' },
  { to: '/checkouts', label: 'Checkout', icone: '⇥', permissao: 'admin.checkins.ver' },
  { to: '/fichas', label: 'Fichas de visita', icone: '▤', permissao: 'admin.fichas.ver' },
  { to: '/banners', label: 'Banners', icone: '▣', permissao: 'admin.banners.gerenciar' },
  { to: '/mailing', label: 'Mailing', icone: '✉', permissao: 'admin.mailing.ver' },
  { to: '/paginas', label: 'Páginas', icone: '▧', permissao: 'admin.paginas.gerenciar' },
  {
    to: '/condicoes-pagamento',
    label: 'Condições de pagamento',
    icone: '¤',
    permissao: 'admin.config.gerenciar',
  },
  { to: '/frete-sankhya', label: 'Frete (Sankhya)', icone: '⛟', permissao: 'admin.config.gerenciar' },
  {
    to: '/catalogo-erp',
    label: 'Catálogo do ERP',
    icone: '▦',
    permissao: 'admin.catalogo.gerenciar',
  },
  {
    to: '/exclusao-dados',
    label: 'Exclusão de dados',
    icone: '⊘',
    permissao: 'admin.exclusao_dados.ver',
  },
  {
    to: '/configuracoes',
    label: 'Configurações',
    icone: '⚙',
    permissao: 'admin.config.gerenciar',
  },
];

export function podeVer(
  user: { perfil: string; permissoes: string[] } | null,
  permissao?: string,
) {
  if (!permissao) return true;
  if (!user) return false;
  return user.perfil === 'admin' || user.permissoes.includes(permissao);
}
