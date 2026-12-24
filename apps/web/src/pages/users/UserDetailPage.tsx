import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  apiErrorMessage,
  getPermissionsCatalog,
  getUser,
  NOME_PERFIL,
  PERFIS,
  perfisQuePodeDar,
  setUserPermissions,
  updateUser,
} from '../../lib/api';
import { EscolherVendedor } from '../../components/users/EscolherVendedor';
import {
  defaultPermissionsForProfile,
  PermissionsEditor,
} from '../../components/users/PermissionsEditor';
import { useAuthStore } from '../../store/auth.store';
import { confirmar } from '@/lib/dialogos';

export default function UserDetailPage() {
  const { id } = useParams();
  const userId = Number(id);
  const qc = useQueryClient();
  const meuPerfil = useAuthStore((s) => s.user?.perfil);
  const [tab, setTab] = useState<'dados' | 'permissoes'>('dados');
  const [accountError, setAccountError] = useState('');
  const [permError, setPermError] = useState('');
  const [permissoes, setPermissoes] = useState<string[]>([]);
  const [codvend, setCodvend] = useState<number | null>(null);
  const [salvo, setSalvo] = useState(false);

  const { data: user, isLoading, error } = useQuery({
    queryKey: ['admin-user', userId],
    queryFn: () => getUser(userId),
    enabled: Number.isFinite(userId) && userId > 0,
  });

  const { data: catalog } = useQuery({
    queryKey: ['permissions-catalog'],
    queryFn: getPermissionsCatalog,
  });

  useEffect(() => {
    if (!user) return;
    setPermissoes(user.permissoes);
    setCodvend(user.codvend ?? null);
  }, [user]);

  const saveAccount = useMutation({
    mutationFn: (payload: Parameters<typeof updateUser>[1]) => updateUser(userId, payload),
    onMutate: () => setSalvo(false),
    onSuccess: () => {
      setAccountError('');
      setSalvo(true);
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
      void qc.invalidateQueries({ queryKey: ['admin-user', userId] });
    },
    onError: (err) =>
      setAccountError(apiErrorMessage(err, 'Não foi possível salvar os dados')),
  });

  const savePerms = useMutation({
    mutationFn: (lista: string[]) => setUserPermissions(userId, lista),
    onSuccess: () => {
      setPermError('');
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
      void qc.invalidateQueries({ queryKey: ['admin-user', userId] });
    },
    onError: (err) =>
      setPermError(apiErrorMessage(err, 'Não foi possível salvar permissões')),
  });

  const trocouVendedor = !!user && codvend !== (user.codvend ?? null);

  const onAccountSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setAccountError('');
    const fd = new FormData(e.currentTarget);
    const password = String(fd.get('password') ?? '').trim();

    saveAccount.mutate({
      name: String(fd.get('name') ?? '').trim(),
      email: String(fd.get('email') ?? '').trim(),
      role: String(fd.get('role') ?? ''),
      released: fd.get('released') === 'on',
      ...(password.length >= 8 ? { password } : {}),
      ...(trocouVendedor ? { seller_code: codvend } : {}),
    });
  };

  if (!Number.isFinite(userId) || userId <= 0) {
    return <p className="error" role="alert">ID inválido.</p>;
  }

  if (isLoading) return <p className="muted">Carregando…</p>;
  if (error || !user) return <p className="error" role="alert">Usuário não encontrado.</p>;

  const isAdmin = user.perfil === 'admin';

  return (
    <div className="page">
      <header className="page-header">
        <p className="muted">
          <Link to="/usuarios">← Usuários</Link>
        </p>
        <h1>{user.nome}</h1>
        <p className="muted">{user.email}</p>
      </header>

      <div className="admin-layout">
      <nav className="tabs" aria-label="Seções">
        <button
          type="button"
          className={tab === 'dados' ? 'tab active' : 'tab'}
          onClick={() => setTab('dados')}
        >
          Dados da conta
        </button>
        <button
          type="button"
          className={tab === 'permissoes' ? 'tab active' : 'tab'}
          onClick={() => setTab('permissoes')}
        >
          Permissões
        </button>
      </nav>

      <div className="admin-content">
      {tab === 'dados' ? (
        <form className="form-card card" onSubmit={onAccountSubmit}>
          <div className="form-grid">
            <label>
              Nome
              <input name="name" defaultValue={user.nome} required maxLength={255} />
            </label>
            <label>
              E-mail
              <input
                name="email"
                type="email"
                defaultValue={user.email}
                required
                maxLength={255}
              />
            </label>
            <label>
              Perfil
              <select name="role" defaultValue={user.perfil}>
                {(user.perfil === 'admin' ? PERFIS : perfisQuePodeDar(meuPerfil)).map((p) => (
                  <option key={p} value={p}>
                    {NOME_PERFIL[p]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nova senha
              <input
                name="password"
                type="password"
                minLength={8}
                placeholder="Deixe vazio para não alterar"
              />
            </label>
            {user.perfil !== 'empresa' ? (
              <EscolherVendedor
                atual={user.codvend}
                valor={codvend}
                aoMudar={(v) => {
                  setCodvend(v);
                  setSalvo(false);
                }}
              />
            ) : null}
            <label className="inline-check span-2">
              <input
                name="released"
                type="checkbox"
                defaultChecked={user.liberado}
              />
              Conta ativa (desmarque para bloquear)
            </label>
          </div>

          <dl className="meta-list">
            <div>
              <dt>Senha local</dt>
              <dd>{user.tem_senha_local ? 'Sim' : 'Não (login só Sankhya)'}</dd>
            </div>
            <div>
              <dt>Criado em</dt>
              <dd>
                {user.created_at
                  ? new Date(user.created_at).toLocaleString('pt-BR')
                  : '—'}
              </dd>
            </div>
          </dl>

          {trocouVendedor ? (
            <p className="muted mt-4" role="status">
              {codvend === null && user.perfil === 'vendedor'
                ? 'Sem vendedor, esta conta não consegue atender clientes nem fazer pedidos. '
                : 'Os próximos pedidos sairão com o novo vendedor. '}
              Ao salvar, a pessoa precisará entrar de novo.
            </p>
          ) : null}
          {salvo ? <p className="status-ok" role="status">Dados salvos.</p> : null}
          {accountError ? <p className="error" role="alert">{accountError}</p> : null}

          <div className="form-actions">
            <button
              type="button"
              className="btn btn-danger"
              onClick={async () => {
                if (await confirmar({ titulo: 'Bloquear este usuário?', acao: 'Bloquear', perigo: true })) {
                  saveAccount.mutate({ released: false });
                }
              }}
            >
              Bloquear
            </button>
            <button
              className="btn btn-primary"
              type="submit"
              disabled={saveAccount.isPending}
            >
              {saveAccount.isPending ? 'Salvando…' : 'Salvar dados'}
            </button>
          </div>
        </form>
      ) : (
        <div className="form-card card">
          {isAdmin ? (
            <p className="muted">
              O <strong>administrador</strong> vê tudo, inclusive a licença e as integrações. Para limitar os menus do painel, troque o perfil para{' '}
              <strong>Supervisor</strong> e desmarque o que ele não deve ver.
            </p>
          ) : (
            <>
              <div className="row between">
                <p className="muted">Marque o que este usuário pode ver no app e no painel. Em
                  "Painel admin" cada item é um menu do painel.</p>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    setPermissoes(defaultPermissionsForProfile(user.perfil, catalog))
                  }
                >
                  Restaurar padrão do perfil
                </button>
              </div>
              <PermissionsEditor value={permissoes} onChange={setPermissoes} />
            </>
          )}

          {permError ? <p className="error" role="alert">{permError}</p> : null}

          {!isAdmin ? (
            <div className="form-actions">
              <button
                className="btn btn-primary"
                type="button"
                disabled={savePerms.isPending}
                onClick={() => savePerms.mutate(permissoes)}
              >
                {savePerms.isPending ? 'Salvando…' : 'Salvar permissões'}
              </button>
            </div>
          ) : null}
        </div>
      )}
      </div>
      </div>
    </div>
  );
}
