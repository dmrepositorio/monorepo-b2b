/**
 * Para onde o clique no banner pode levar.
 *
 * Só caminho da própria loja (`/busca?grupo=…`) ou endereço `https://`. O link
 * vai direto para o `href` da vitrine e para o app: `javascript:` executaria
 * código de quem cadastrou na sessão de quem clica, e `http:` abre página sem
 * TLS. `//host` e `/\host` ficam de fora porque o navegador lê os dois como
 * outro domínio, mesmo começando com barra.
 *
 * Vazio passa: é como o painel tira o link de uma peça.
 */
export const LINK_PERMITIDO =
  /^\s*(?:\/(?![/\\])\S*|https:\/\/[^\s/\\]\S*)?\s*$/i;

export const MENSAGEM_LINK =
  'Link deve ser um caminho da loja (começando com /) ou um endereço https://';
