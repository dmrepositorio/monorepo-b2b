import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { Perfil, Permissao } from '../../modules/admin/permissions.catalog';

export const PERMISSOES_KEY = 'permissoesExigidas';
export const PERMISSOES_QUALQUER_KEY = 'permissoesQualquer';
export const AUTENTICADO_KEY = 'exigeSessao';

/**
 * A rota só responde para quem tem a permissão.
 *
 * Exige sessão junto: sem saber quem está chamando não há o que conferir. Mais
 * de uma chave = precisa de todas.
 */
export const RequirePermission = (...permissoes: Permissao[]) =>
  SetMetadata(PERMISSOES_KEY, permissoes);

/** Uma das chaves basta — checkout do cliente PJ precisa de lista de TGFTPV. */
export const RequireAnyPermission = (...permissoes: Permissao[]) =>
  SetMetadata(PERMISSOES_QUALQUER_KEY, permissoes);

/** Exige sessão válida, sem cobrar permissão específica. */
export const Autenticado = () => SetMetadata(AUTENTICADO_KEY, true);

export const SOMENTE_ADMIN_KEY = 'somenteAdmin';

/**
 * Só o perfil admin (o fornecedor): licença e credenciais de integração.
 *
 * Fora do catálogo de permissões de propósito: quem gerencia usuários no
 * cliente não consegue dar esse acesso a ninguém, nem a si.
 */
export const SomenteAdmin = () => SetMetadata(SOMENTE_ADMIN_KEY, true);

export const IGNORA_SESSAO_KEY = 'ignoraSessao';

/**
 * Rota de login: não confere o token que vier junto.
 *
 * Nas demais, token vencido dá 401 mesmo em rota pública — é assim que o
 * cliente descobre que a sessão caiu. No login isso trancaria para fora
 * justamente quem está tentando entrar de novo.
 */
export const IgnoraSessao = () => SetMetadata(IGNORA_SESSAO_KEY, true);

/** Origem do pedido derivada do papel da sessão (nunca do corpo da requisição). */
export type OrigemPedido = 'vendedor' | 'empresa';

/** Quem está logado, já com as permissões carregadas do banco. */
export type Sessao = {
  id: number;
  /** Linha de `user_sessions` — o logout encerra por ela. */
  sid: string;
  nome: string;
  email: string;
  perfil: Perfil;
  /**
   * Vendedor fixado no login (vínculo do vendedor, ou o de atendimento do
   * cliente PJ). É o CODVEND do pedido — o do app não vale.
   */
  codvendSessao: number | null;
  /** CODVEND do vínculo de vendedor; nulo para empresa e admin sem vínculo. */
  codvend: number | null;
  /**
   * CODPARC da conta de empresa (cliente B2B); nulo para os demais. Quando
   * existe, manda sobre o `codparc` que vem na requisição: o cliente só vê o
   * preço e só compra como ele mesmo.
   */
  codparc: number | null;
  /**
   * CODEMP vinculado à sessão no login (`user_sessions.dados.empresa.codemp`
   * ou `user_integrations.meta.codemp`). Nulo quando a sessão não definiu um.
   */
  codemp: number | null;
  /** Origem do pedido derivada do papel da sessão; nulo para quem não emite pedido. */
  origemPedido: OrigemPedido | null;
  /** Somente sessão de vendedor pode ajustar preço unitário no pedido. */
  podeAjustarPreco: boolean;
  /** CNPJ/documento cadastrado em `users.documento` (14 dígitos para empresa). */
  documento?: string | null;
  permissoes: Permissao[];
};

export const UsuarioLogado = createParamDecorator(
  (_dados: unknown, ctx: ExecutionContext): Sessao =>
    (ctx.switchToHttp().getRequest<Request>() as any).usuario,
);
