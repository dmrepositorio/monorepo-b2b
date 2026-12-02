import type { UsuarioSessao } from '@/lib/api/types';
import type { SessaoPublica } from './session-publica';

type SessaoComPerfil =
  | Pick<UsuarioSessao, 'perfil'>
  | Pick<SessaoPublica, 'perfil'>
  | null
  | undefined;

/**
 * Sessão de vendedor: login pelo usuário do ERP, perfil 'V'.
 * Conveniência de UI apenas — a barreira real de autorização é aplicada na API.
 */
export function ehVendedor(sessao: SessaoComPerfil): boolean {
  return sessao?.perfil?.perfil_valor === 'V';
}

/** Mesma regra do app: o menu some quando falta a permissão. */
export function pode(sessao: UsuarioSessao | null | undefined, permissao: string) {
  return sessao?.permissoes?.includes(permissao) ?? false;
}
