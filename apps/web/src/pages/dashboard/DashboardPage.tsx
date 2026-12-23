import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '../../store/auth.store';
import { getPermissionsCatalog } from '../../lib/api';

export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const { data: catalog } = useQuery({
    queryKey: ['permissions-catalog'],
    queryFn: getPermissionsCatalog,
  });

  return (
    <div className="page">
      <header className="page-header">
        <h1>Dashboard</h1>
        <p className="muted">Bem-vindo, {user?.nome}</p>
      </header>

      <section className="grid cards">
        <article className="card">
          <h2>Perfil</h2>
          <p>{user?.perfil}</p>
          {user?.codvend ? <p className="muted">CODVEND: {user.codvend}</p> : null}
        </article>
        <article className="card">
          <h2>Permissões</h2>
          <p>{user?.permissoes?.length ? user.permissoes.length : 'Admin — acesso total'}</p>
        </article>
        <article className="card">
          <h2>Áreas do app</h2>
          <p>{catalog?.areas?.length ?? '—'} grupos no catálogo</p>
        </article>
      </section>

      <section className="card">
        <h2>Atalhos</h2>
        <ul className="link-list">
          <li>
            <Link to="/usuarios">Gerenciar usuários e permissões</Link>
          </li>
          <li>
            <Link to="/checkins">Ver check-ins e fotos de fachada</Link>
          </li>
          <li>
            <Link to="/checkouts">Ver check-outs de visitas</Link>
          </li>
          <li>
            <Link to="/fichas">Ver fichas de cadastro de visita</Link>
          </li>
        </ul>
      </section>
    </div>
  );
}
