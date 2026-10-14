import type { UsuarioSessao } from '@/lib/api/types';

/** Sessão de vendedor: login pelo usuário do ERP, perfil 'V'. */
export function ehVendedor(sessao: UsuarioSessao | null | undefined): boolean {
  return sessao?.perfil?.perfil_valor === 'V';
}

/** Mesma regra do app: o menu some quando falta a permissão. */
export function pode(sessao: UsuarioSessao | null | undefined, permissao: string) {
  return sessao?.permissoes?.includes(permissao) ?? false;
}
