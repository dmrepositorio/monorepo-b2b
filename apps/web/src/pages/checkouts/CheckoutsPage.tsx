import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  apiErrorMessage,
  exportCheckoutsExcel,
  listCheckouts,
} from '../../lib/api';

const POR_PAGINA = 50;

function nomeArquivoPadrao(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `checkouts-${y}-${m}-${day}.xlsx`;
}

function formatarDocumento(doc?: string | null): string {
  const d = (doc ?? '').replace(/\D/g, '');
  if (d.length === 14) {
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  }
  if (d.length === 11) {
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  }
  return doc?.trim() || '—';
}

export default function CheckoutsPage() {
  const [clienteInput, setClienteInput] = useState('');
  const [vendedorInput, setVendedorInput] = useState('');
  const [filtroCliente, setFiltroCliente] = useState('');
  const [filtroVendedor, setFiltroVendedor] = useState('');
  const [page, setPage] = useState(1);

  const [ordemVendedor, setOrdemVendedor] = useState<'asc' | 'desc' | null>(null);
  const [observacao, setObservacao] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);
  const [erroExportacao, setErroExportacao] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const c = clienteInput.trim();
      const v = vendedorInput.trim();
      setFiltroCliente((atual) => {
        if (atual !== c) setPage(1);
        return c;
      });
      setFiltroVendedor((atual) => {
        if (atual !== v) setPage(1);
        return v;
      });
    }, 350);
    return () => window.clearTimeout(t);
  }, [clienteInput, vendedorInput]);

  const queryParams = useMemo(() => {
    const params: Record<string, string | number> = { page, limit: POR_PAGINA };
    if (filtroCliente) params.cliente = filtroCliente;
    if (filtroVendedor) params.vendedor = filtroVendedor;
    return params;
  }, [page, filtroCliente, filtroVendedor]);

  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['admin-checkouts', queryParams],
    queryFn: () => listCheckouts(queryParams),
    placeholderData: keepPreviousData,
  });

  const linhas = useMemo(() => {
    const lista = [...(data?.items ?? [])];
    if (!ordemVendedor) return lista;
    const sinal = ordemVendedor === 'asc' ? 1 : -1;
    return lista.sort(
      (a, b) =>
        sinal * (a.vendedor.nome ?? '').localeCompare(b.vendedor.nome ?? '', 'pt-BR') ||
        +new Date(b.registrado_em) - +new Date(a.registrado_em),
    );
  }, [data, ordemVendedor]);

  const total = data?.total ?? 0;
  const totalPages = data?.total_pages ?? 1;
  const inicio = total === 0 ? 0 : (page - 1) * POR_PAGINA + 1;
  const fim = Math.min(page * POR_PAGINA, total);
  const temFiltro = Boolean(clienteInput.trim() || vendedorInput.trim());

  // Clique alterna: A→Z, Z→A, volta à ordem por data.
  const alternarOrdem = () =>
    setOrdemVendedor((o) => (o === null ? 'asc' : o === 'asc' ? 'desc' : null));

  const aplicarBuscaAgora = (e: React.FormEvent) => {
    e.preventDefault();
    setFiltroCliente(clienteInput.trim());
    setFiltroVendedor(vendedorInput.trim());
    setPage(1);
  };

  const limparFiltros = () => {
    setClienteInput('');
    setVendedorInput('');
    setFiltroCliente('');
    setFiltroVendedor('');
    setPage(1);
  };

  const aoExportar = async () => {
    setExportando(true);
    setErroExportacao(null);
    try {
      const params: Record<string, string | number> = {};
      if (filtroCliente) params.cliente = filtroCliente;
      if (filtroVendedor) params.vendedor = filtroVendedor;
      const { blob, filename } = await exportCheckoutsExcel(params);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename ?? nomeArquivoPadrao();
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErroExportacao(apiErrorMessage(err, 'Não foi possível exportar os check-outs.'));
    } finally {
      setExportando(false);
    }
  };

  return (
    <div className="page">
      <header className="page-header row">
        <div>
          <h1>Checkout</h1>
          <p className="muted">Saídas de visita registradas pelos vendedores</p>
        </div>
        <button
          type="button"
          className="btn"
          disabled={exportando}
          onClick={aoExportar}
        >
          {exportando ? 'Exportando…' : 'Exportar Excel'}
        </button>
      </header>

      <form className="toolbar card" onSubmit={aplicarBuscaAgora}>
        <label>
          Cliente
          <input
            value={clienteInput}
            onChange={(e) => setClienteInput(e.target.value)}
            placeholder="Nome, CNPJ ou código"
          />
        </label>
        <label>
          Vendedor
          <input
            value={vendedorInput}
            onChange={(e) => setVendedorInput(e.target.value)}
            placeholder="Nome ou código"
          />
        </label>
        <button type="submit" className="btn btn-primary">
          Buscar
        </button>
        {temFiltro ? (
          <button type="button" className="btn" onClick={limparFiltros}>
            Limpar
          </button>
        ) : null}
      </form>

      {isLoading ? <p className="muted">Carregando…</p> : null}
      {error ? <p className="error">Não foi possível carregar check-outs.</p> : null}
      {erroExportacao ? <p className="error">{erroExportacao}</p> : null}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Data</th>
              <th aria-sort={ordemVendedor === 'asc' ? 'ascending' : ordemVendedor === 'desc' ? 'descending' : 'none'}>
                <button type="button" className="th-ordenar" onClick={alternarOrdem}>
                  Vendedor {ordemVendedor === 'asc' ? '▲' : ordemVendedor === 'desc' ? '▼' : '↕'}
                </button>
              </th>
              <th>Cliente</th>
              <th>CNPJ/CPF</th>
              <th>Cidade</th>
              <th>Observação</th>
            </tr>
          </thead>
          <tbody>
            {!isLoading && linhas.length === 0 ? (
              <tr>
                <td colSpan={7} className="muted">
                  Nenhum check-out encontrado.
                </td>
              </tr>
            ) : null}
            {linhas.map((c) => (
              <tr key={c.id}>
                <td>{c.id}</td>
                <td>{new Date(c.registrado_em).toLocaleString('pt-BR')}</td>
                <td>
                  {c.vendedor.nome ?? '—'} ({c.vendedor.codvend})
                </td>
                <td>
                  {c.cliente.nome ?? '—'} ({c.cliente.codparc})
                </td>
                <td>{formatarDocumento(c.cliente.cnpj)}</td>
                <td>{c.cliente.cidade ?? '—'}</td>
                <td>
                  {c.observacao?.trim() ? (
                    <button
                      type="button"
                      className="justificativa-celula"
                      title="Ver observação completa"
                      onClick={() => setObservacao(c.observacao.trim())}
                    >
                      {c.observacao.trim()}
                    </button>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <nav className="paginacao" aria-label="Paginação de check-outs">
        <span className="muted">
          {total > 0
            ? `Mostrando ${inicio}–${fim} de ${total.toLocaleString('pt-BR')} registros`
            : '0 registros'}
          {isFetching && !isLoading ? ' · Atualizando…' : ''}
        </span>
        <div className="paginacao-botoes">
          <button
            type="button"
            className="btn"
            disabled={page <= 1 || isFetching}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Anterior
          </button>
          <span className="paginacao-pagina">
            Página {page} de {totalPages}
          </span>
          <button
            type="button"
            className="btn"
            disabled={page >= totalPages || isFetching}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Próxima
          </button>
        </div>
      </nav>

      {observacao !== null ? (
        <ObservacaoModal texto={observacao} aoFechar={() => setObservacao(null)} />
      ) : null}
    </div>
  );
}

function ObservacaoModal({ texto, aoFechar }: { texto: string; aoFechar: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [aoFechar]);

  return (
    <div className="modal-fundo" onClick={aoFechar}>
      <div
        className="modal-caixa"
        role="dialog"
        aria-modal="true"
        aria-labelledby="observacao-titulo"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="observacao-titulo">Observação do check-out</h2>
        <p className="modal-texto">{texto}</p>
        <button type="button" className="btn" onClick={aoFechar} autoFocus>
          Fechar
        </button>
      </div>
    </div>
  );
}
