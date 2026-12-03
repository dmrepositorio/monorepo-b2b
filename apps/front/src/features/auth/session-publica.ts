import type { UsuarioSessao } from '@/lib/api/types';

/**
 * Subconjunto mínimo da sessão enviado no HTML (`initialSessao`).
 *
 * Leva apenas o que a UI precisa no primeiro render (nome exibido no topo e
 * flag de papel vendedor vs. empresa). Nenhum dado pessoal (e-mail, CPF/CNPJ,
 * telefone, endereço/`codend`/`codbai`/`codcid`), `codparc`, `permissoes` nem
 * situação/crédito vai para o HTML ou payload RSC.
 *
 * Telas e ações que precisam dos dados completos buscam sob demanda na API
 * autenticada (`GET /api/gateway/sessao`).
 */
export type SessaoPublica = {
  nomeusu: string | null;
  nomeusucplt: string | null;
  perfil?: {
    perfil_valor: string;
  };
  customer: {
    nomeparc: string | null;
  } | null;
};

/**
 * Projeta a sessão completa do servidor para o mínimo necessário no HTML.
 * Campos sensíveis/PII são deliberadamente omitidos.
 */
export function projetarSessaoPublica(
  sessao: UsuarioSessao | null | undefined,
): SessaoPublica | null {
  if (!sessao) return null;

  const nomeCliente = sessao.customer
    ? (sessao.customer.nomeparc ?? sessao.customer.razaosocial ?? null)
    : null;

  return {
    nomeusu: sessao.nomeusu ?? null,
    nomeusucplt: sessao.nomeusucplt ?? null,
    ...(sessao.perfil?.perfil_valor != null
      ? { perfil: { perfil_valor: sessao.perfil.perfil_valor } }
      : {}),
    customer: sessao.customer ? { nomeparc: nomeCliente } : null,
  };
}
