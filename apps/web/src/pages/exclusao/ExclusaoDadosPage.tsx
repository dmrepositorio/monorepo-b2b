import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiErrorMessage, concluirExclusao, listExclusoes } from '../../lib/api';
import { confirmar } from '@/lib/dialogos';

/**
 * Pedidos feitos em /excluir-dados na loja (página exigida pela Google Play).
 * Quem atende apaga a conta e marca "Concluído"; a linha fica como prova.
 */
export default function ExclusaoDadosPage() {
  const qc = useQueryClient();
  const pedidos = useQuery({ queryKey: ['exclusoes'], queryFn: listExclusoes });

  const concluir = useMutation({
    mutationFn: concluirExclusao,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['exclusoes'] }),
  });

  const lista = pedidos.data ?? [];
  const pendentes = lista.filter((p) => !p.concluido_em).length;

  return (
    <div className="page">
      <header className="page-header">
        <h1>Exclusão de dados</h1>
        <p className="muted">
          Pedidos feitos em <a href="/excluir-dados" target="_blank" rel="noreferrer">/excluir-dados</a> na loja
          {lista.length ? ` · ${pendentes} pendente${pendentes === 1 ? '' : 's'}` : ''}
        </p>
      </header>

      {pedidos.isLoading ? <p className="muted">Carregando…</p> : null}
      {pedidos.error ? <p className="error" role="alert">{apiErrorMessage(pedidos.error)}</p> : null}
      {concluir.error ? (
        <p className="error" role="alert">
          {apiErrorMessage(concluir.error, 'Não foi possível concluir')}
        </p>
      ) : null}
      {pedidos.data && lista.length === 0 ? <p className="card muted">Nenhum pedido recebido.</p> : null}

      {lista.length > 0 ? (
        <div className="table-wrap card">
          <table>
            <thead>
              <tr>
                <th>Data</th>
                <th>CNPJ</th>
                <th>Responsável</th>
                <th>E-mail</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => (
                <tr key={p.id}>
                  <td>{new Date(p.created_at).toLocaleString('pt-BR')}</td>
                  <td>{cnpj(p.cnpj)}</td>
                  <td>{p.responsavel}</td>
                  <td>
                    <a href={`mailto:${p.email}`}>{p.email}</a>
                  </td>
                  <td>
                    <span className={p.concluido_em ? 'status-ok' : 'status-blocked'}>
                      {p.concluido_em
                        ? `Concluído em ${new Date(p.concluido_em).toLocaleDateString('pt-BR')}`
                        : 'Pendente'}
                    </span>
                  </td>
                  <td>
                    {p.concluido_em ? null : (
                      <button
                        type="button"
                        className="btn"
                        disabled={concluir.isPending}
                        onClick={async () => {
                          const sim = await confirmar({
                            titulo: `Marcar o pedido de ${cnpj(p.cnpj)} como concluído?`,
                            descricao: 'Isto só registra a conclusão. Apague a conta antes de marcar.',
                            acao: 'Concluir',
                          });
                          if (sim) concluir.mutate(p.id);
                        }}
                      >
                        Concluir
                      </button>
                    )}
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

function cnpj(d: string) {
  return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}
