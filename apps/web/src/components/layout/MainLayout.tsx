import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/auth.store';

const links = [
  { to: '/painel', label: 'Início', end: true },
  { to: '/usuarios', label: 'Usuários' },
  { to: '/checkins', label: 'Check-ins' },
  { to: '/fichas', label: 'Fichas de visita' },
  { to: '/banners', label: 'Banners' },
  { to: '/mailing', label: 'Mailing' },
  { to: '/configuracoes', label: 'Configurações' },
];

export function MainLayout() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-title">B2B Admin</span>
          <span className="brand-sub">Força de Vendas</span>
        </div>
        <nav className="nav">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} className="nav-link">
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="user-chip">
            <strong>{user?.nome}</strong>
            <span>{user?.email}</span>
            <span className="badge">{user?.perfil}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            Sair
          </button>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
