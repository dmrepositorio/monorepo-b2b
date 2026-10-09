import { useQuery } from '@tanstack/react-query';
import { listCheckins } from '../../lib/api';

export default function CheckinsPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-checkins'],
    queryFn: () => listCheckins({ limit: 50 }),
  });

  return (
    <div className="page">
      <header className="page-header">
        <h1>Check-ins</h1>
        <p className="muted">Visitas registradas com foto da fachada</p>
      </header>

      {isLoading ? <p className="muted">Carregando…</p> : null}
      {error ? <p className="error">Não foi possível carregar check-ins.</p> : null}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Data</th>
              <th>Vendedor</th>
              <th>Cliente</th>
              <th>Distância (m)</th>
              <th>Validado</th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((c) => (
              <tr key={c.codchk}>
                <td>{c.codchk}</td>
                <td>{new Date(c.registrado_em).toLocaleString('pt-BR')}</td>
                <td>
                  {c.vendedor.nome} ({c.vendedor.codvend})
                </td>
                <td>
                  {c.cliente.nome} ({c.cliente.codparc})
                </td>
                <td>{c.distancia_metros ?? '—'}</td>
                <td>{c.validado ? 'Sim' : 'Não'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
