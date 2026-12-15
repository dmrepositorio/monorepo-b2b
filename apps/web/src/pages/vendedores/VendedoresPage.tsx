import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  apiErrorMessage,
  getSincronizacaoVendedores,
  listVendedoresErp,
  sincronizarVendedores,
  type SincronizacaoVendedores,
  type SituacaoVendedor,
} from '../../lib/api';
import { podeVer } from '../../lib/menu';
import { useAuthStore } from '../../store/auth.store';

const TIPOS: Record<number, string> = {
  1: 'Comprador',
  2: 'Executante',
  3: 'Gerente',
  4: 'Vendedor',
  5: 'Supervisor',
  6: 'Técnico',
  7: 'Representante',
};

const SITUACOES: { valor: SituacaoVendedor; label: string }[] = [
  { valor: 'ativos', label: 'Ativos' },
  { valor: 'inativos', label: 'Inativos' },
  { valor: 'aviso', label: 'Com aviso' },
  { valor: 'removidos', label: 'Removidos do ERP' },
  { valor: 'todos', label: 'Todos' },
];

const dataHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';

function resumoSincronizacao(s: SincronizacaoVendedores) {
  const u = s.ultima;
  if (u.rodando) return 'Sincronizando…';
  if (!u.iniciado_em) return 'Ainda não sincronizado.';
  if (u.erro) return `Última sincronização falhou em ${dataHora(u.terminado_em)}: ${u.erro}`;
  const tipo = u.tipo === 'completa' ? 'carga completa' : 'alterações';
  return (
    `Última sincronização (${tipo}) em ${dataHora(u.terminado_em)}: ${u.lidos} lidos` +
    (u.ilegiveis ? `, ${u.ilegiveis} com aviso` : '') +
    (u.removidos ? `, ${u.removidos} removidos` : '') +
    '.'
  );
}

export default function VendedoresPage() {
  const user = useAuthStore((s) => s.user);
  const podeSincronizar = podeVer(user, 'admin.usuarios.gerenciar');
  const qc = useQueryClient();
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState<SituacaoVendedor>('ativos');
  const [erro, setErro] = useState<string | null>(null);

  const sinc = useQuery({
    queryKey: ['vendedores-erp-sinc'],
    queryFn: getSincronizacaoVendedores,
    refetchInterval: (q) => (q.state.data?.ultima.rodando ? 3000 : false),
  });
  const rodando = !!sinc.data?.ultima.rodando;

  const lista = useQuery({
    queryKey: ['vendedores-erp', busca, situacao, sinc.data?.ultima.terminado_em],
    queryFn: () =>
      listVendedoresErp({ situacao, ...(busca.trim() ? { busca: busca.trim() } : {}) }),
  });

  const sincronizar = useMutation({
    mutationFn: (completa: boolean) => sincronizarVendedores(completa),
    onMutate: () => setErro(null),
    onSuccess: (d) => qc.setQueryData(['vendedores-erp-sinc'], d),
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível sincronizar')),
  });

  return (
    <div className="page">
      <header className="page-header row">
        <div>
          <h1>Vendedores</h1>
          <p className="muted">Vendedores do ERP, lidos pela API Gateway do Sankhya</p>
        </div>
        {podeSincronizar ? (
          <div className="row">
            <button
              type="button"
              className="btn"
              disabled={rodando || sincronizar.isPending}
              onClick={() => sincronizar.mutate(true)}
              title="Relê todos os vendedores do ERP"
            >
              Carga completa
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={rodando || sincronizar.isPending}
              onClick={() => sincronizar.mutate(false)}
            >
              {rodando ? 'Sincronizando…' : 'Sincronizar'}
            </button>
          </div>
        ) : null}
      </header>

      {sinc.data ? (
        <div className="card">
          {sinc.data.configurado ? (
            <>
              <p>
                <strong>{sinc.data.ativos}</strong> ativos de {sinc.data.total} vendedores
                {sinc.data.avisos ? (
                  <>
                    {' · '}
                    <span className="status-blocked">{sinc.data.avisos} com aviso</span>
                  </>
                ) : null}
                {sinc.data.removidos ? ` · ${sinc.data.removidos} removidos do ERP` : ''}
              </p>
              <p className="muted">{resumoSincronizacao(sinc.data)}</p>
            </>
          ) : (
            <p className="muted">
              Configure a API Gateway do Sankhya em Configurações → Integrações para importar os
              vendedores.
            </p>
          )}
        </div>
      ) : null}
      {erro ? <p className="error">{erro}</p> : null}

      <div className="toolbar card">
        <label>
          Buscar
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nome, parceiro, e-mail ou código"
          />
        </label>
        <label>
          Situação
          <select
            value={situacao}
            onChange={(e) => setSituacao(e.target.value as SituacaoVendedor)}
          >
            {SITUACOES.map((s) => (
              <option key={s.valor} value={s.valor}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {lista.isLoading ? <p className="muted">Carregando…</p> : null}
      {lista.error ? <p className="error">Não foi possível carregar os vendedores.</p> : null}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Código</th>
              <th>Nome</th>
              <th>Tipo</th>
              <th>Parceiro</th>
              <th>E-mail</th>
              <th>Usuário Sankhya</th>
              <th>Situação</th>
            </tr>
          </thead>
          <tbody>
            {(lista.data ?? []).map((v) => (
              <tr key={v.codvend}>
                <td>{v.codvend}</td>
                <td>{v.nome}</td>
                <td>{v.tipo ? (TIPOS[v.tipo] ?? v.tipo) : '—'}</td>
                <td>{v.nome_parceiro ?? '—'}</td>
                <td>{v.email || v.email_usuario || '—'}</td>
                <td>{v.nome_usuario ?? '—'}</td>
                <td>
                  {v.removido_no_erp ? (
                    <span className="status-blocked">Removido do ERP</span>
                  ) : v.erro_leitura ? (
                    <span className="muted">Situação desconhecida</span>
                  ) : (
                    <span className={v.ativo ? 'status-ok' : 'muted'}>
                      {v.ativo ? 'Ativo' : 'Inativo'}
                    </span>
                  )}
                  {v.erro_leitura ? (
                    <>
                      {' '}
                      <span className="badge" title={v.erro_leitura}>
                        não lido pela API
                      </span>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
            {lista.data && lista.data.length === 0 ? (
              <tr>
                <td colSpan={7} className="muted">
                  Nenhum vendedor nesta situação.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
