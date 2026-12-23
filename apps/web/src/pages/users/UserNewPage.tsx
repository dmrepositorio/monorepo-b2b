import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  apiErrorMessage,
  createUser,
  getPermissionsCatalog,
  PERFIS,
} from '../../lib/api';
import {
  defaultPermissionsForProfile,
  PermissionsEditor,
} from '../../components/users/PermissionsEditor';

export default function UserNewPage() {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [perfil, setPerfil] = useState<string>('vendedor');
  const [permissoes, setPermissoes] = useState<string[]>([]);
  const [customPerms, setCustomPerms] = useState(false);

  const { data: catalog } = useQuery({
    queryKey: ['permissions-catalog'],
    queryFn: getPermissionsCatalog,
  });

  useEffect(() => {
    if (!customPerms) {
      setPermissoes(defaultPermissionsForProfile(perfil, catalog));
    }
  }, [perfil, catalog, customPerms]);

  const mutation = useMutation({
    mutationFn: createUser,
    onSuccess: (user) => navigate(`/usuarios/${user.id}`),
    onError: (err) => setError(apiErrorMessage(err, 'Não foi possível criar o usuário')),
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    const fd = new FormData(e.currentTarget);
    const sellerRaw = String(fd.get('seller_code') ?? '').trim();
    const seller_code = sellerRaw ? Number(sellerRaw) : undefined;

    mutation.mutate({
      name: String(fd.get('name') ?? '').trim(),
      email: String(fd.get('email') ?? '').trim(),
      role: String(fd.get('role') ?? 'vendedor'),
      password: String(fd.get('password') ?? ''),
      ...(seller_code && seller_code > 0 ? { seller_code } : {}),
      ...(perfil !== 'admin' && customPerms ? { permissoes } : {}),
    });
  };

  return (
    <div className="page">
      <header className="page-header">
        <p className="muted">
          <Link to="/usuarios">← Usuários</Link>
        </p>
        <h1>Novo usuário</h1>
      </header>

      <form className="form-card card" onSubmit={onSubmit}>
        <div className="form-grid">
          <label>
            Nome *
            <input name="name" required maxLength={255} />
          </label>
          <label>
            E-mail *
            <input name="email" type="email" required maxLength={255} />
          </label>
          <label>
            Perfil *
            <select
              name="role"
              value={perfil}
              onChange={(e) => setPerfil(e.target.value)}
              required
            >
              {PERFIS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label>
            Senha *
            <input name="password" type="password" minLength={8} required />
          </label>
          <label>
            CODVEND (opcional)
            <input name="seller_code" type="number" min={1} placeholder="Ex.: 49" />
          </label>
        </div>

        {perfil !== 'admin' ? (
          <section className="form-section">
            <div className="row between">
              <h2>Permissões</h2>
              <label className="inline-check">
                <input
                  type="checkbox"
                  checked={customPerms}
                  onChange={(e) => setCustomPerms(e.target.checked)}
                />
                Personalizar (senão usa o padrão do perfil)
              </label>
            </div>
            <PermissionsEditor
              value={permissoes}
              onChange={setPermissoes}
              disabled={!customPerms}
            />
          </section>
        ) : (
          <p className="muted">Perfil admin tem acesso total — sem permissões granulares.</p>
        )}

        {error ? <p className="error" role="alert">{error}</p> : null}

        <div className="form-actions">
          <Link className="btn" to="/usuarios">
            Cancelar
          </Link>
          <button className="btn btn-primary" type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Criando…' : 'Criar usuário'}
          </button>
        </div>
      </form>
    </div>
  );
}
