import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  apiErrorMessage,
  convidarVendedor,
  definirCarteiraVendedor,
  desativarVendedor,
  getCarteiraVendedores,
  getSincronizacaoClientes,
  getSincronizacaoVendedores,
  listAcessosVendedores,
  listVendedoresErp,
  reativarVendedor,
  sincronizarClientes,
  sincronizarVendedores,
  type AcessoVendedor,
  type SincronizacaoClientes,
  type SincronizacaoVendedores,
  type SituacaoVendedor,
  type VendedorErp,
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

function resumoClientes(s: SincronizacaoClientes) {
  const u = s.ultima;
  if (u.rodando) {
    return u.tipo === 'completa'
      ? `Carga completa em andamento: ${u.lidos} clientes lidos até agora.`
      : 'Sincronizando…';
  }
  if (!u.iniciado_em) return 'Ainda não sincronizado.';
  if (u.erro) return `Última sincronização falhou em ${dataHora(u.terminado_em)}: ${u.erro}`;
  const tipo = u.tipo === 'completa' ? 'carga completa' : 'alterações';
  return (
    `Última sincronização (${tipo}) em ${dataHora(u.terminado_em)}: ${u.lidos} lidos` +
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

  const acessos = useQuery({ queryKey: ['vendedores-acessos'], queryFn: listAcessosVendedores });

  const sincCli = useQuery({
    queryKey: ['clientes-erp-sinc'],
    queryFn: getSincronizacaoClientes,
    refetchInterval: (q) => (q.state.data?.ultima.rodando ? 5000 : false),
  });
  const rodandoCli = !!sincCli.data?.ultima.rodando;
  const carteira = useQuery({
    queryKey: ['carteira-vendedores', sincCli.data?.ultima.terminado_em],
    queryFn: getCarteiraVendedores,
  });
  const todosClientes = useMemo(
    () => new Set(carteira.data?.todos_clientes ?? []),
    [carteira.data],
  );
  const sincronizarCli = useMutation({
    mutationFn: (completa: boolean) => sincronizarClientes(completa),
    onMutate: () => setErro(null),
    onSuccess: (d) => qc.setQueryData(['clientes-erp-sinc'], d),
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível sincronizar os clientes')),
  });
  const definirTodos = useMutation({
    mutationFn: ({ codvend, todos }: { codvend: number; todos: boolean }) =>
      definirCarteiraVendedor(codvend, todos),
    onMutate: () => setErro(null),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['carteira-vendedores'] }),
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível alterar a carteira')),
  });
  const acessoPor = useMemo(
    () => new Map((acessos.data ?? []).map((a) => [a.codvend, a])),
    [acessos.data],
  );
  const [convidando, setConvidando] = useState<VendedorErp | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const alternar = useMutation({
    mutationFn: ({ codvend, ativar }: { codvend: number; ativar: boolean }) =>
      ativar ? reativarVendedor(codvend) : desativarVendedor(codvend),
    onMutate: () => {
      setErro(null);
      setAviso(null);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['vendedores-acessos'] }),
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível alterar o acesso')),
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
          <p className="muted">
            Vendedores do ERP, lidos pela API Gateway do Sankhya. O acesso ao app e à loja é por
            convite.
          </p>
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
      {sincCli.data?.configurado ? (
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <p>
                <strong>Clientes do ERP:</strong> {sincCli.data.ativos} ativos de{' '}
                {sincCli.data.total}
                {sincCli.data.removidos ? ` · ${sincCli.data.removidos} removidos do ERP` : ''}
                {' · '}
                {sincCli.data.em_uso ? (
                  <span className="status-ok">busca e carteira pela cópia do B2B</span>
                ) : (
                  <span className="muted">busca ainda direto no ERP (aguardando a 1ª carga)</span>
                )}
              </p>
              <p className="muted">{resumoClientes(sincCli.data)}</p>
            </div>
            {podeSincronizar ? (
              <div className="row">
                <button
                  type="button"
                  className="btn"
                  disabled={rodandoCli || sincronizarCli.isPending}
                  onClick={() => sincronizarCli.mutate(true)}
                  title="Relê todos os clientes do ERP (pode levar alguns minutos)"
                >
                  Carga completa
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={rodandoCli || sincronizarCli.isPending}
                  onClick={() => sincronizarCli.mutate(false)}
                >
                  {rodandoCli ? 'Sincronizando…' : 'Sincronizar clientes'}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {erro ? <p className="error">{erro}</p> : null}
      {aviso ? <p className="status-ok">{aviso}</p> : null}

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
              <th title="Clientes ativos em que é vendedor ou assessor no ERP">Carteira</th>
              <th>Acesso ao B2B</th>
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
                <td>
                  <CelulaCarteira
                    clientes={carteira.data?.clientes[String(v.codvend)] ?? 0}
                    todos={todosClientes.has(v.codvend)}
                    emUso={!!carteira.data?.em_uso}
                    podeGerenciar={podeSincronizar}
                    ocupado={definirTodos.isPending}
                    aoAlternar={(todos) => definirTodos.mutate({ codvend: v.codvend, todos })}
                  />
                </td>
                <td>
                  <CelulaAcesso
                    vendedor={v}
                    acesso={acessoPor.get(v.codvend)}
                    podeGerenciar={podeSincronizar}
                    ocupado={alternar.isPending}
                    aoConvidar={() => {
                      setAviso(null);
                      setConvidando(v);
                    }}
                    aoAlternar={(ativar) => {
                      const acao = ativar ? 'Reativar' : 'Desativar';
                      if (window.confirm(`${acao} o acesso de ${v.nome}?`)) {
                        alternar.mutate({ codvend: v.codvend, ativar });
                      }
                    }}
                  />
                </td>
              </tr>
            ))}
            {lista.data && lista.data.length === 0 ? (
              <tr>
                <td colSpan={9} className="muted">
                  Nenhum vendedor nesta situação.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {convidando ? (
        <ConviteModal
          vendedor={convidando}
          acesso={acessoPor.get(convidando.codvend)}
          aoFechar={() => setConvidando(null)}
          aoEnviar={(a) => {
            qc.invalidateQueries({ queryKey: ['vendedores-acessos'] });
            setConvidando(null);
            setAviso(`Convite enviado para ${a.email}. O link vale por 7 dias.`);
          }}
        />
      ) : null}
    </div>
  );
}

function CelulaCarteira({
  clientes,
  todos,
  emUso,
  podeGerenciar,
  ocupado,
  aoAlternar,
}: {
  clientes: number;
  todos: boolean;
  emUso: boolean;
  podeGerenciar: boolean;
  ocupado: boolean;
  aoAlternar: (todos: boolean) => void;
}) {
  return (
    <div>
      <span className={todos ? 'status-ok' : undefined}>
        {todos ? 'Todos os clientes' : emUso ? `${clientes} clientes` : '—'}
      </span>
      {podeGerenciar ? (
        <label
          className="muted"
          style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.85em' }}
          title="Libera a base inteira de clientes para este vendedor (ex.: promotor)"
        >
          <input
            type="checkbox"
            checked={todos}
            disabled={ocupado}
            onChange={(e) => aoAlternar(e.target.checked)}
          />
          vê todos
        </label>
      ) : null}
    </div>
  );
}

const ROTULO_ACESSO: Record<AcessoVendedor['situacao'], string> = {
  sem_acesso: 'Sem acesso',
  convidado: 'Convidado',
  ativo: 'Ativo',
  desativado: 'Desativado',
};

function CelulaAcesso({
  vendedor,
  acesso,
  podeGerenciar,
  ocupado,
  aoConvidar,
  aoAlternar,
}: {
  vendedor: VendedorErp;
  acesso: AcessoVendedor | undefined;
  podeGerenciar: boolean;
  ocupado: boolean;
  aoConvidar: () => void;
  aoAlternar: (ativar: boolean) => void;
}) {
  const situacao = acesso?.situacao ?? 'sem_acesso';
  const vencido =
    situacao === 'convidado' &&
    !!acesso?.convite_expira_em &&
    new Date(acesso.convite_expira_em).getTime() < Date.now();
  const podeConvidar = vendedor.ativo && !vendedor.removido_no_erp && situacao !== 'desativado';

  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <span
        className={situacao === 'ativo' ? 'status-ok' : situacao === 'desativado' ? 'status-blocked' : 'muted'}
        title={acesso?.email ?? undefined}
      >
        {vencido ? 'Convite vencido' : ROTULO_ACESSO[situacao]}
      </span>
      {podeGerenciar && podeConvidar ? (
        <button type="button" className="btn" onClick={aoConvidar} disabled={ocupado}>
          {situacao === 'sem_acesso' ? 'Convidar' : situacao === 'ativo' ? 'Novo convite' : 'Reenviar'}
        </button>
      ) : null}
      {podeGerenciar && acesso && situacao !== 'sem_acesso' ? (
        <button
          type="button"
          className="btn"
          onClick={() => aoAlternar(situacao === 'desativado')}
          disabled={ocupado}
        >
          {situacao === 'desativado' ? 'Reativar' : 'Desativar'}
        </button>
      ) : null}
    </div>
  );
}

function ConviteModal({
  vendedor,
  acesso,
  aoFechar,
  aoEnviar,
}: {
  vendedor: VendedorErp;
  acesso: AcessoVendedor | undefined;
  aoFechar: () => void;
  aoEnviar: (a: AcessoVendedor) => void;
}) {
  const [email, setEmail] = useState(
    acesso?.email ?? vendedor.email ?? vendedor.email_usuario ?? '',
  );
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [aoFechar]);

  const enviar = useMutation({
    mutationFn: () => convidarVendedor(vendedor.codvend, email.trim()),
    onMutate: () => setErro(null),
    onSuccess: aoEnviar,
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível enviar o convite')),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    enviar.mutate();
  }

  return (
    <div className="modal-fundo" onClick={aoFechar}>
      <form
        className="modal-caixa"
        role="dialog"
        aria-modal="true"
        aria-labelledby="convite-titulo"
        onClick={(e) => e.stopPropagation()}
        onSubmit={onSubmit}
      >
        <h2 id="convite-titulo">Convidar {vendedor.nome}</h2>
        <p className="modal-texto">
          O vendedor recebe um link por e-mail para criar a senha. Depois, entra no app e na loja
          com este e-mail. O link vale por 7 dias e um convite novo invalida o anterior.
        </p>
        <label>
          E-mail
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
          />
        </label>
        {erro ? <p className="error">{erro}</p> : null}
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={aoFechar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={enviar.isPending || !email.trim()}>
            {enviar.isPending ? 'Enviando…' : 'Enviar convite'}
          </button>
        </div>
      </form>
    </div>
  );
}
