/**
 * Credenciais da API Gateway do Sankhya (REST) em vigor.
 *
 * Fica fora do Nest pelo mesmo motivo do `erp-config.store`: quem lê pode
 * estar fora da injeção. A origem é sempre o painel (Configurações →
 * Integrações): o Gateway não tem configuração no `.env`.
 */

export type AmbienteGateway = 'sandbox' | 'producao';

export type ConfigGateway = {
  ambiente: AmbienteGateway;
  clientId: string;
  clientSecret: string;
  xToken: string;
};

export const URL_GATEWAY: Record<AmbienteGateway, string> = {
  sandbox: 'https://api.sandbox.sankhya.com.br',
  producao: 'https://api.sankhya.com.br',
};

let atual: ConfigGateway | null = null;
let notaModelo: number | null = null;
const ouvintes = new Set<() => void>();

/** Avisa só quando muda o que afeta o login (o cliente descarta o token). */
export function definirGateway(nova: ConfigGateway | null): void {
  const chave = (c: ConfigGateway | null) =>
    c ? `${c.ambiente}\0${c.clientId}\0${c.clientSecret}\0${c.xToken}` : '';
  const antes = chave(atual);
  atual = nova;
  if (chave(atual) !== antes) ouvintes.forEach((f) => f());
}

export function configGateway(): ConfigGateway | null {
  return atual;
}

/**
 * Nro. único do Modelo de Notas e Pedidos que o Gateway exige ao incluir
 * pedido. Vale sozinho, mesmo antes das credenciais.
 */
export function definirNotaModelo(n: number | null): void {
  notaModelo = n;
}

export function notaModeloGateway(): number | null {
  return notaModelo;
}

export function aoMudarGateway(f: () => void): () => void {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

/** Só para testes. */
export function _reiniciarGatewayParaTeste(): void {
  atual = null;
  notaModelo = null;
  ouvintes.clear();
}
