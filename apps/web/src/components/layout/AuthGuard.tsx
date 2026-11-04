import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../store/auth.store';

/**
 * Para onde ir depois de entrar: a tela em que a sessão caiu, ou o painel.
 * Só caminho interno — `//site` ou URL completa viraria um redirecionamento
 * para fora.
 */
export function destinoAposLogin(search: string) {
  const voltar = new URLSearchParams(search).get('voltar');
  return voltar?.startsWith('/') && !voltar.startsWith('//') ? voltar : '/painel';
}

export function AuthGuard() {
  const token = useAuthStore((s) => s.token);
  const hydrated = useAuthStore((s) => s.hydrated);
  const { pathname, search } = useLocation();

  if (!hydrated) {
    return <div className="page-center muted">Carregando sessão…</div>;
  }

  if (!token) {
    const voltar = encodeURIComponent(pathname + search);
    return <Navigate to={`/login?voltar=${voltar}`} replace />;
  }

  return <Outlet />;
}

export function LoginPublicGate() {
  const token = useAuthStore((s) => s.token);
  const hydrated = useAuthStore((s) => s.hydrated);
  const { search } = useLocation();

  if (!hydrated) {
    return <div className="page-center muted">Carregando…</div>;
  }

  if (token) {
    return <Navigate to={destinoAposLogin(search)} replace />;
  }

  return <Outlet />;
}
