import { useQuery } from '@tanstack/react-query';
import { SelecaoBusca } from '@/components/ui/selecao-busca';
import { listVendedoresErp } from '../../lib/api';
import { opcaoVendedor } from '../../lib/vendedores';

/** Busca nos vendedores ativos do Sankhya, para ligar a conta a um CODVEND. */
export function EscolherVendedor({
  atual,
  valor,
  aoMudar,
}: {
  /** CODVEND gravado na conta: aparece na lista mesmo se inativo. */
  atual?: number | null;
  valor: number | null;
  aoMudar: (codvend: number | null) => void;
}) {
  const lista = useQuery({
    queryKey: ['vendedores-erp', 'todos-metas'],
    queryFn: () => listVendedoresErp({ situacao: 'todos' }),
  });
  const opcoes = (lista.data ?? [])
    .filter((v) => (v.ativo && !v.removido_no_erp) || v.codvend === atual)
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    .map(opcaoVendedor);
  if (atual != null && !opcoes.some((o) => o.valor === atual)) {
    opcoes.unshift({ valor: atual, nome: `Vendedor ${atual}` });
  }

  return (
    <SelecaoBusca
      rotulo="Vendedor no Sankhya (CODVEND)"
      opcoes={opcoes}
      valor={valor}
      aoMudar={aoMudar}
      dica="Sem vendedor. Busque por nome ou código"
      desativado={lista.isLoading}
      erro={lista.error ? 'Não foi possível carregar os vendedores do Sankhya.' : undefined}
    />
  );
}
