import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiErrorMessage } from '../../lib/api';
import { listPaginas } from '../../lib/paginas.api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
        <Button asChild>
          <Link to="/paginas/nova">Nova página</Link>
        </Button>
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
                <th>Rodapé</th>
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
                    <Badge variant={p.publicada ? 'success' : 'secondary'}>
                      {p.publicada ? 'Publicada' : 'Rascunho'}
                    </Badge>
                  </td>
                  <td>
                    {p.no_rodape ? (
                      <Badge variant="outline">No rodapé · {p.ordem}</Badge>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>{new Date(p.updated_at).toLocaleString('pt-BR')}</td>
                  <td>
                    <Button asChild variant="outline" size="sm">
                      <Link to={`/paginas/${p.id}`}>Editar</Link>
                    </Button>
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
