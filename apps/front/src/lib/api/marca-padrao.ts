/**
 * Marca usada quando o painel não configurou nada: a da Social, que é a
 * instância original. Fica fora do `marca.ts` (server-only) para os
 * componentes de cliente e os testes importarem.
 */
export const MARCA_PADRAO = {
  nome: 'Social Distribuidora',
  slogan: 'Peças & Acessórios',
  descricao:
    'Catálogo B2B da Social Distribuidora. Peças de linha leve, pesada e moto para o varejo.',
  corPrimaria: '#EB5A0E',
  corEscura: '#1D2127',
  telefone: '0800 595 010',
  /** Texto do rodapé quando o painel não tem descrição. */
  sobre:
    'Distribuidora de autopeças com entrega ágil para oficinas, frotas e varejo em todo o Brasil.',
} as const;

/** `#RRGGBB` → `"R G B"`, o formato das variáveis de cor do Tailwind. */
export function canaisRgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}
