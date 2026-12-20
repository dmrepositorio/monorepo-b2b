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

type ItemMenu = {
  to: string;
  label: string;
  icone: LucideIcon;
  end?: boolean;
  permissao?: string;
};

export const MENU_PAINEL: ItemMenu[] = [
  { to: '/painel', label: 'Início', icone: Home, end: true },
  { to: '/usuarios', label: 'Usuários', icone: Users, permissao: 'admin.usuarios.ver' },
  { to: '/vendedores', label: 'Vendedores', icone: UserRound, permissao: 'admin.usuarios.ver' },
  { to: '/metas', label: 'Metas', icone: Target, permissao: 'admin.usuarios.ver' },
  { to: '/checkins', label: 'Check-ins', icone: LogIn, permissao: 'admin.checkins.ver' },
  { to: '/checkouts', label: 'Checkout', icone: LogOut, permissao: 'admin.checkins.ver' },
  { to: '/fichas', label: 'Fichas de visita', icone: ClipboardList, permissao: 'admin.fichas.ver' },
  { to: '/banners', label: 'Banners', icone: Image, permissao: 'admin.banners.gerenciar' },
  { to: '/mailing', label: 'Mailing', icone: Mail, permissao: 'admin.mailing.ver' },
  { to: '/paginas', label: 'Páginas', icone: FileText, permissao: 'admin.paginas.gerenciar' },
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
];

export function podeVer(
  user: { perfil: string; permissoes: string[] } | null,
  permissao?: string,
) {
  if (!permissao) return true;
  if (!user) return false;
  return user.perfil === 'admin' || user.permissoes.includes(permissao);
}
