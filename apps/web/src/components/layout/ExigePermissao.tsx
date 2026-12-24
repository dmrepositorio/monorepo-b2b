import type { ReactNode } from 'react';
import { useAuthStore } from '../../store/auth.store';
import { podeVer } from '../../lib/menu';

/** Tela fora do menu do usuário: avisa em vez de carregar e dar erro da API. */
export function ExigePermissao({
  permissao,
  children,
}: {
  permissao: string;
  children: ReactNode;
}) {
  const user = useAuthStore((s) => s.user);
  if (podeVer(user, permissao)) return <>{children}</>;
  return (
    <div className="page">
      <h1>Sem acesso</h1>
      <p className="card muted">
        Seu acesso não inclui esta tela. Fale com o administrador.
      </p>
    </div>
  );
}
