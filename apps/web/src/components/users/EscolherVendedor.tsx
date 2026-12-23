import { useQuery } from '@tanstack/react-query';
import { listVendedoresErp } from '../../lib/api';
import { TIPOS_VENDEDOR } from '../../lib/vendedores';

/** Lista dos vendedores ativos do Sankhya, para ligar a conta a um CODVEND. */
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
  const todos = lista.data ?? [];
  const opcoes = todos
    .filter((v) => (v.ativo && !v.removido_no_erp) || v.codvend === atual)
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const semNome = atual != null && !opcoes.some((v) => v.codvend === atual);

  return (
    <label>
      Vendedor no Sankhya (CODVEND)
      <select
        value={valor ?? ''}
        disabled={lista.isLoading}
        onChange={(e) => aoMudar(e.target.value ? Number(e.target.value) : null)}
      >
        <option value="">Sem vendedor</option>
        {semNome ? <option value={atual}>Vendedor {atual}</option> : null}
        {opcoes.map((v) => (
          <option key={v.codvend} value={v.codvend}>
            {v.nome} ({v.codvend}){v.tipo ? `, ${TIPOS_VENDEDOR[v.tipo] ?? 'outro'}` : ''}
            {v.ativo && !v.removido_no_erp ? '' : ', inativo'}
          </option>
        ))}
      </select>
      {lista.error ? (
        <small className="error" role="alert">
          Não foi possível carregar os vendedores do Sankhya.
        </small>
      ) : null}
    </label>
  );
}
