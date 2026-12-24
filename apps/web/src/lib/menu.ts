/**
 * Menu lateral do painel e a permissão que libera cada item.
 *
 * As chaves são as mesmas que a API exige nas rotas de cada tela
 * (`permissions.catalog.ts`): esconder aqui só evita o clique que daria
 * "Seu acesso não inclui…". Perfil `admin` vê tudo, como no guard da API.
 */
import {
  Ban,
  Database,
  FileText,
  Home,
  KeyRound,
  Image,
  LogIn,
  LogOut,
  Mail,
  Settings,
  Target,
  Truck,
  UserRound,
  Users,
  ClipboardList,
  type LucideIcon,
} from 'lucide-react';

/**
 * Só o perfil admin (o fornecedor). Não existe no catálogo de permissões, então
 * nenhuma marcação de usuário libera — igual ao `@SomenteAdmin` da API.
 */
export const SO_ADMIN = 'perfil:admin';

type ItemMenu = {
  to: string;
  label: string;
  icone: LucideIcon;
  end?: boolean;
  permissao?: string;
  /** Recurso da licença; desligado, o item some para todos, até o admin. */
  recurso?: string;
};

export const MENU_PAINEL: ItemMenu[] = [
  { to: '/painel', label: 'Início', icone: Home, end: true },
  { to: '/usuarios', label: 'Usuários', icone: Users, permissao: 'admin.usuarios.ver' },
  { to: '/vendedores', label: 'Vendedores', icone: UserRound, permissao: 'admin.usuarios.ver' },
  { to: '/metas', label: 'Metas', icone: Target, permissao: 'admin.usuarios.ver', recurso: 'metas' },
  { to: '/checkins', label: 'Check-ins', icone: LogIn, permissao: 'admin.checkins.ver', recurso: 'forca_campo' },
  { to: '/checkouts', label: 'Checkout', icone: LogOut, permissao: 'admin.checkins.ver', recurso: 'forca_campo' },
  {
    to: '/fichas',
    label: 'Fichas de visita',
    icone: ClipboardList,
    permissao: 'admin.fichas.ver',
    recurso: 'forca_campo',
  },
  { to: '/banners', label: 'Banners', icone: Image, permissao: 'admin.banners.gerenciar', recurso: 'personalizacao' },
  { to: '/mailing', label: 'Mailing', icone: Mail, permissao: 'admin.mailing.ver' },
  {
    to: '/paginas',
    label: 'Páginas',
    icone: FileText,
    permissao: 'admin.paginas.gerenciar',
    recurso: 'personalizacao',
  },
  { to: '/frete', label: 'Frete', icone: Truck, permissao: 'admin.config.gerenciar' },
  {
    to: '/catalogo-erp',
    label: 'Catálogo do ERP',
    icone: Database,
    permissao: 'admin.catalogo.gerenciar',
  },
  {
    to: '/exclusao-dados',
    label: 'Exclusão de dados',
    icone: Ban,
    permissao: 'admin.exclusao_dados.ver',
  },
  {
    to: '/configuracoes',
    label: 'Configurações',
    icone: Settings,
    permissao: 'admin.config.gerenciar',
  },
  { to: '/licenca', label: 'Licenciamento', icone: KeyRound, permissao: SO_ADMIN },
];

export function podeVer(
  user: { perfil: string; permissoes: string[] } | null,
  permissao?: string,
) {
  if (!permissao) return true;
  if (!user) return false;
  return user.perfil === 'admin' || user.permissoes.includes(permissao);
}

/**
 * Recurso liberado na instância (`GET /settings` → `recursos`). Sem a
 * informação (API antiga), trata como ligado: a API corta de todo jeito.
 */
export function recursoLigado(recursos: Record<string, boolean> | null | undefined, recurso?: string) {
  return !recurso || recursos?.[recurso] !== false;
}
