import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { listUsers, NOME_PERFIL, PERFIS } from '../../lib/api';

export default function UsersPage() {
  const [busca, setBusca] = useState('');
  const [role, setRole] = useState('');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-users', busca, role],
    queryFn: () =>
      listUsers({
        limit: 100,
        ...(busca.trim() ? { busca: busca.trim() } : {}),
        ...(role ? { role } : {}),
      }),
  });

  return (
    <div className="page">
      <header className="page-header row">
        <div>
          <h1>Usuários</h1>
          <p className="muted">Contas, perfis e permissões do app</p>
        </div>
        <Link className="btn btn-primary" to="/usuarios/novo">
          Novo usuário
        </Link>
      </header>

      <div className="toolbar card">
        <label>
          Buscar
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nome ou e-mail"
          />
        </label>
        <label>
          Perfil
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">Todos</option>
            {PERFIS.map((p) => (
              <option key={p} value={p}>
                {NOME_PERFIL[p]}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn" onClick={() => void refetch()}>
          Atualizar
        </button>
      </div>

      {isLoading ? <p className="muted">Carregando…</p> : null}
      {error ? <p className="error" role="alert">Não foi possível carregar usuários.</p> : null}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>E-mail</th>
              <th>Perfil</th>
              <th>CODVEND</th>
              <th>Status</th>
              <th>Permissões</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((u) => (
              <tr key={u.id}>
                <td>{u.nome}</td>
                <td>{u.email}</td>
                <td>
                  <span className="badge">{u.perfil}</span>
                </td>
                <td>{u.codvend ?? '—'}</td>
                <td>
                  <span className={u.liberado ? 'status-ok' : 'status-blocked'}>
                    {u.liberado ? 'Ativo' : 'Bloqueado'}
                  </span>
                </td>
                <td>{u.perfil === 'admin' ? 'todas' : u.permissoes.length}</td>
                <td>
                  <Link className="btn" to={`/usuarios/${u.id}`} aria-label={`Editar ${u.nome}`}>
                    Editar
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
