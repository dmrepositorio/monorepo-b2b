/** Extrai até 14 dígitos numéricos de um CNPJ. */
export function somenteDigitosCnpj(valor: string): string {
  return valor.replace(/\D/g, '').slice(0, 14);
}

/** Aplica máscara visual progressiva de CNPJ (`00.000.000/0000-00`). */
export function formatarMascaraCnpj(valor: string): string {
  const digitos = somenteDigitosCnpj(valor);
  if (digitos.length <= 2) return digitos;
  if (digitos.length <= 5) return `${digitos.slice(0, 2)}.${digitos.slice(2)}`;
  if (digitos.length <= 8) {
    return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5)}`;
  }
  if (digitos.length <= 12) {
    return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5, 8)}/${digitos.slice(8)}`;
  }
  return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5, 8)}/${digitos.slice(8, 12)}-${digitos.slice(12)}`;
}

/** Valida CNPJ com 14 dígitos e dígitos verificadores (módulo 11). */
export function validarCnpj(valor: string): boolean {
  const cnpj = valor.replace(/\D/g, '');
  if (cnpj.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(cnpj)) return false;

  const digitos = cnpj.split('').map(Number);
  const pesos = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  let soma = 0;
  for (let i = 0; i < 12; i += 1) {
    soma += digitos[i] * pesos[i + 1];
  }
  let resto = soma % 11;
  const dv1 = resto < 2 ? 0 : 11 - resto;
  if (digitos[12] !== dv1) return false;

  soma = 0;
  for (let i = 0; i < 13; i += 1) {
    soma += digitos[i] * pesos[i];
  }
  resto = soma % 11;
  const dv2 = resto < 2 ? 0 : 11 - resto;

  return digitos[13] === dv2;
}
