import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiErrorMessage, listPaginas } from '../../lib/api';
import { urlDaLoja } from './loja';

/** Páginas institucionais da loja: /privacidade e as que forem criadas. */
export default function PaginasPage() {
  const paginas = useQuery({ queryKey: ['paginas'], queryFn: listPaginas });
  const lista = paginas.data ?? [];

  return (
    <div className="page">
      <header className="page-header row">
        <div>
          <h1>Páginas</h1>
          <p className="muted">Páginas da loja, editadas aqui e publicadas em /endereço</p>
        </div>
        <Link className="btn btn-primary" to="/paginas/nova">
          Nova página
        </Link>
      </header>

      {paginas.isLoading ? <p className="muted">Carregando…</p> : null}
      {paginas.error ? <p className="error" role="alert">{apiErrorMessage(paginas.error)}</p> : null}
      {paginas.data && lista.length === 0 ? <p className="card muted">Nenhuma página criada.</p> : null}

      {lista.length > 0 ? (
        <div className="table-wrap card">
          <table>
            <thead>
              <tr>
                <th>Título</th>
                <th>Endereço</th>
                <th>Situação</th>
                <th>Atualizada</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link to={`/paginas/${p.id}`}>{p.titulo}</Link>
                  </td>
                  <td>
                    <a href={urlDaLoja(p.slug)} target="_blank" rel="noreferrer">
                      /{p.slug}
                    </a>
                  </td>
                  <td>
                    <span className={p.publicada ? 'status-ok' : 'status-blocked'}>
                      {p.publicada ? 'Publicada' : 'Rascunho'}
                    </span>
                  </td>
                  <td>{new Date(p.updated_at).toLocaleString('pt-BR')}</td>
                  <td>
                    <Link className="btn" to={`/paginas/${p.id}`}>
                      Editar
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
