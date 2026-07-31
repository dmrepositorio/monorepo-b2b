import { randomInt } from 'crypto';

/**
 * Código de verificação de 6 dígitos.
 *
 * O original preenchia com um dígito aleatório em vez de zero; aqui sorteamos
 * os 6 dígitos direto, o que dá a mesma distribuição sem o caso especial.
 * Sempre tratado como string — códigos com zero à esquerda são válidos.
 */
export function generateVerificationCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/**
 * Mascara o e-mail para exibição: mantém o primeiro terço do nome, completa
 * com '*' até 15 caracteres e preserva o domínio.
 *
 *   contato@empresa.com.br -> con************@empresa.com.br
 */
export function maskEmail(email: string): string {
  const [name = '', domain = ''] = String(email ?? '').split('@');
  const keep = Math.trunc(name.length / 3);
  const masked = name.slice(0, keep).padEnd(15, '*');

  return domain ? `${masked}@${domain}` : `${masked}@`;
}
