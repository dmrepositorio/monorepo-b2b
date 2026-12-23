import { useQuery } from '@tanstack/react-query';
import { listFichas } from '../../lib/api';

function formatCnpj(cnpj: string) {
  if (cnpj.length !== 14) return cnpj;
  return cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}

export default function FichasPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-fichas'],
    queryFn: () => listFichas({ limit: 50 }),
  });

  return (
    <div className="page">
      <header className="page-header">
        <h1>Fichas de visita</h1>
        <p className="muted">Cadastros levantados em campo pelos vendedores</p>
      </header>

      {isLoading ? <p className="muted">Carregando…</p> : null}
      {error ? <p className="error" role="alert">Não foi possível carregar fichas.</p> : null}

      {!isLoading && !error && (data ?? []).length === 0 ? (
        <p className="muted">Nenhuma ficha cadastrada ainda.</p>
      ) : null}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Data</th>
              <th>Vendedor</th>
              <th>CNPJ</th>
              <th>Cidade</th>
              <th>Região</th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((f) => (
              <tr key={f.id}>
                <td>{f.id}</td>
                <td>{new Date(f.created_at).toLocaleString('pt-BR')}</td>
                <td>
                  {f.seller_name} ({f.seller_code})
                </td>
                <td>{formatCnpj(f.cnpj)}</td>
                <td>{f.cidade}</td>
                <td>{f.regiao}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
