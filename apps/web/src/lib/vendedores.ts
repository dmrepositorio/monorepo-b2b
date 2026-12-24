import type { OpcaoBusca } from '@/components/ui/selecao-busca';
import type { VendedorErp } from './api';

/** Tipo do vendedor no Sankhya (TGFVEN.TIPVEND), como a API numera. */
export const TIPOS_VENDEDOR: Record<number, string> = {
  1: 'Comprador',
  2: 'Executante',
  3: 'Gerente',
  4: 'Vendedor',
  5: 'Supervisor',
  6: 'Técnico',
  7: 'Representante',
};

/** Opção de vendedor para a seleção com busca. */
export function opcaoVendedor(v: VendedorErp): OpcaoBusca {
  const detalhe = [
    v.tipo ? (TIPOS_VENDEDOR[v.tipo] ?? 'outro tipo') : null,
    v.removido_no_erp ? 'removido' : v.ativo ? null : 'inativo',
  ].filter(Boolean);
  return {
    valor: v.codvend,
    nome: v.nome,
    detalhe: detalhe.join(', ') || undefined,
    busca: [v.email, v.email_usuario, v.nome_usuario, v.nome_parceiro].filter(Boolean).join(' '),
  };
}
