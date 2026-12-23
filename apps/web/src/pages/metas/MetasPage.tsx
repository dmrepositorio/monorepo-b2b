import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiErrorMessage, listMetas, listVendedoresErp } from '../../lib/api';

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function mesAtual() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function nomeMes(mes: string) {
  const [a, m] = mes.split('-').map(Number);
  if (!a || !m) return mes;
  return new Date(a, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

type Linha = { codvend: number; nome: string; ativo: boolean; meta: number };

/**
 * Metas de venda por vendedor no mês, lidas do Sankhya (TGFMET). Somente
 * leitura: o cadastro é feito no ERP. O app e a loja mostram o realizado
 * contra este valor.
 */
export default function MetasPage() {
  const [mes, setMes] = useState(mesAtual);
  const [busca, setBusca] = useState('');
  const mesValido = /^\d{4}-(0[1-9]|1[0-2])$/.test(mes);

  const vendedores = useQuery({
    queryKey: ['vendedores-erp', 'todos-metas'],
    queryFn: () => listVendedoresErp({ situacao: 'todos' }),
  });
  const metas = useQuery({
    queryKey: ['metas', mes],
    queryFn: () => listMetas({ mes }),
    enabled: mesValido,
  });

  const linhas = useMemo<Linha[]>(() => {
    const porVend = new Map((vendedores.data ?? []).map((v) => [v.codvend, v]));
    const termo = busca.trim().toUpperCase();
    return (metas.data ?? [])
      .map((m) => {
        const v = porVend.get(m.codvend);
        return {
          codvend: m.codvend,
          nome: v?.nome ?? `Vendedor ${m.codvend}`,
          ativo: !!v && v.ativo && !v.removido_no_erp,
          meta: m.valor,
        };
      })
      .filter((l) => !termo || `${l.codvend} ${l.nome}`.toUpperCase().includes(termo))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [vendedores.data, metas.data, busca]);

  const total = (metas.data ?? []).reduce((s, m) => s + m.valor, 0);

  return (
    <div className="page">
      <header className="page-header">
        <h1>Metas dos vendedores</h1>
        <p className="muted">
          Meta de venda de cada vendedor no mês, lida do Sankhya. O app e a loja comparam o
          faturado com este valor. Sem meta, o vendedor fica sem o acompanhamento do mês.
        </p>
      </header>

      <p className="card" role="note">
        O cadastro das metas é feito no Sankhya (tela de Metas, tabela TGFMET), na previsão de
        receita do vendedor no mês. Esta tela só mostra o que está no ERP.
      </p>

      <div className="toolbar card">
        <label>
          Mês
          <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
        </label>
        <label>
          Buscar
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nome ou código"
          />
        </label>
        {metas.data ? (
          <p style={{ margin: 0 }}>
            <strong>{metas.data.length}</strong> com meta em {nomeMes(mes)} · total{' '}
            <strong>{moeda(total)}</strong>
          </p>
        ) : null}
      </div>

      {!mesValido ? <p className="error" role="alert">Escolha um mês.</p> : null}
      {metas.isLoading ? <p className="muted">Carregando…</p> : null}
      {vendedores.error ? (
        <p className="muted">
          Nomes dos vendedores indisponíveis: {apiErrorMessage(vendedores.error, 'erro inesperado')}
        </p>
      ) : null}
      {metas.error ? (
        <p className="error" role="alert">
          Não foi possível carregar as metas: {apiErrorMessage(metas.error, 'erro inesperado')}
        </p>
      ) : null}

      {metas.data ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Vendedor</th>
                <th>Meta de {nomeMes(mes)}</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={`${mes}-${l.codvend}`}>
                  <td>{l.codvend}</td>
                  <td>
                    {l.nome}
                    {!l.ativo ? (
                      <>
                        {' '}
                        <span className="badge">inativo</span>
                      </>
                    ) : null}
                  </td>
                  <td>{moeda(l.meta)}</td>
                </tr>
              ))}
              {linhas.length === 0 ? (
                <tr>
                  <td colSpan={3} className="muted">
                    {metas.data.length === 0
                      ? `Nenhuma meta cadastrada no Sankhya para ${nomeMes(mes)}.`
                      : 'Nenhum vendedor encontrado.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
