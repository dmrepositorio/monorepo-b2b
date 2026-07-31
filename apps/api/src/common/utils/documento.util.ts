/** Remove tudo que não for dígito. CPF/CNPJ é sempre comparado só com dígitos. */
export function onlyDigits(value: string): string {
  return String(value ?? '').replace(/\D/g, '');
}

/**
 * Valida CNPJ (14 dígitos, dois DVs).
 *
 * Diferente do Laravel original, string vazia é `false` — lá a regra não era
 * implícita e o validator pulava valores em branco, fazendo isCnpj('') === true.
 */
export function isCnpj(value: string): boolean {
  const cnpj = onlyDigits(value);

  if (cnpj.length !== 14) return false;
  if (new RegExp(`^${cnpj[0]}{14}$`).test(cnpj)) return false;

  const digits = cnpj.split('').map(Number);
  const weights = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  // DV1: 12 termos, pesos [5,4,3,2,9,8,7,6,5,4,3,2]
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += digits[i] * weights[i + 1];
  let rest = sum % 11;
  const dv1 = rest < 2 ? 0 : 11 - rest;
  if (digits[12] !== dv1) return false;

  // DV2: 13 termos, pesos [6,5,4,3,2,9,8,7,6,5,4,3,2] — inclui o DV1
  sum = 0;
  for (let i = 0; i < 13; i++) sum += digits[i] * weights[i];
  rest = sum % 11;
  const dv2 = rest < 2 ? 0 : 11 - rest;

  return digits[13] === dv2;
}
