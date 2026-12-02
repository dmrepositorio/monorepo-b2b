import type { UsuarioSessao } from '@/lib/api/types';

/** Sessão de vendedor: login pelo usuário do ERP, perfil 'V'. */
export function ehVendedor(sessao: UsuarioSessao | null | undefined): boolean {
  return sessao?.perfil?.perfil_valor === 'V';
}

/**
 * Sessão de empresa B2B com CNPJ (14 dígitos).
 * Vendedor (mesmo montando pedido para um cliente), usuário sem CNPJ ou
 * sessão anônima não são elegíveis ao pagamento online.
 *
 * ATENÇÃO (PR #89 / B2B-22): exige `UsuarioSessao` completa (com `codparc` e
 * `cgc_cpf`). Nunca passar `SessaoPublica` — se o Checkout migrar para
 * `SessaoPublica`, passar o detalhe de `useSessionDetalhe`.
 */
export function ehEmpresaComCnpj(sessao: UsuarioSessao | null | undefined): boolean {
  if (!sessao || ehVendedor(sessao)) return false;
  if (sessao.perfil?.perfil_valor !== 'E') return false;
  if (!sessao.customer?.codparc) return false;
  const documento = (sessao.customer.cgc_cpf ?? '').replace(/\D/g, '');
  return documento.length === 14;
}

/** Mesma regra do app: o menu some quando falta a permissão. */
export function pode(sessao: UsuarioSessao | null | undefined, permissao: string) {
  return sessao?.permissoes?.includes(permissao) ?? false;
}
