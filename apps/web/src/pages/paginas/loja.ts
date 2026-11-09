/**
 * Onde a página aparece. No domínio da loja o painel divide o host com ela
 * (o Traefik separa por caminho); no subdomínio painel-b2b a loja é outra.
 */
export function urlDaLoja(slug: string) {
  const host = window.location.host.replace(/^painel-/, '');
  return `${window.location.protocol}//${host}/${slug}`;
}
