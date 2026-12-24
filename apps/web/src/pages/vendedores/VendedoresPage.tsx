import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  apiErrorMessage,
  convidarVendedor,
  definirCarteiraVendedor,
  desativarVendedor,
  getCarteiraVendedores,
  getSincronizacaoVendedores,
  listAcessosVendedores,
  listVendedoresErp,
  reativarVendedor,
  sincronizarVendedores,
  type AcessoVendedor,
  type SituacaoVendedor,
  type VendedorErp,
} from '../../lib/api';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { podeVer } from '../../lib/menu';
import { useAuthStore } from '../../store/auth.store';
import { confirmar } from '@/lib/dialogos';
import { SelecaoBusca, semAcento } from '@/components/ui/selecao-busca';
import { opcaoVendedor, TIPOS_VENDEDOR as TIPOS } from '@/lib/vendedores';

const SITUACOES: { valor: SituacaoVendedor; label: string }[] = [
  { valor: 'ativos', label: 'Ativos' },
  { valor: 'inativos', label: 'Inativos' },
  { valor: 'aviso', label: 'Desconhecida' },
  { valor: 'removidos', label: 'Removidos' },
  { valor: 'todos', label: 'Todas' },
];

const dataHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';

type FiltroAcesso = '' | AcessoVendedor['situacao'] | 'indevido';

const temAcesso = (a: AcessoVendedor | undefined) =>
  a?.situacao === 'ativo' || a?.situacao === 'convidado';

/** Fora do Sankhya (inativo ou removido), mas ainda entra no B2B. */
const acessoIndevido = (v: VendedorErp, a: AcessoVendedor | undefined) =>
  temAcesso(a) && !v.erro_leitura && (v.removido_no_erp || !v.ativo);

function naSituacao(v: VendedorErp, s: SituacaoVendedor) {
  if (s === 'todos') return true;
  if (s === 'removidos') return v.removido_no_erp;
  if (v.removido_no_erp) return false;
  if (s === 'aviso') return !!v.erro_leitura;
  // Sem leitura, a situação é desconhecida: não entra em inativos.
  return s === 'ativos' ? v.ativo : !v.ativo && !v.erro_leitura;
}

const nomeTipo = (t: number) => (t ? (TIPOS[t] ?? `Tipo ${t}`) : 'Sem tipo');

export default function VendedoresPage() {
  const user = useAuthStore((s) => s.user);
  const podeGerenciar = podeVer(user, 'admin.usuarios.gerenciar');
  const qc = useQueryClient();
  const [busca, setBusca] = useState('');
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const [tipo, setTipo] = useState('');
  const [situacao, setSituacao] = useState<SituacaoVendedor>('ativos');
  const [filtroAcesso, setFiltroAcesso] = useState<FiltroAcesso>('');
  const [filtroCarteira, setFiltroCarteira] = useState<'' | 'propria' | 'todos'>('');
  const [empresa, setEmpresa] = useState('');
  const [convidando, setConvidando] = useState<VendedorErp | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const limparMensagens = () => {
    setErro(null);
    setAviso(null);
  };

  const sinc = useQuery({
    queryKey: ['vendedores-erp-sinc'],
    queryFn: getSincronizacaoVendedores,
    refetchInterval: (q) => (q.state.data?.ultima.rodando ? 2000 : false),
  });
  const rodando = !!sinc.data?.ultima.rodando;

  // Vêm todos de uma vez: os filtros abaixo são na hora, sem ir ao servidor.
  const lista = useQuery({
    queryKey: ['vendedores-erp', 'todos-metas'],
    queryFn: () => listVendedoresErp({ situacao: 'todos' }),
  });
  const acessos = useQuery({ queryKey: ['vendedores-acessos'], queryFn: listAcessosVendedores });
  const carteira = useQuery({ queryKey: ['carteira-vendedores'], queryFn: getCarteiraVendedores });

  const estavaRodando = useRef(false);
  useEffect(() => {
    if (estavaRodando.current && !rodando) {
      qc.invalidateQueries({ queryKey: ['vendedores-erp'] });
      if (!sinc.data?.ultima.erro) setAviso('Situação dos vendedores conferida no Sankhya.');
    }
    estavaRodando.current = rodando;
  }, [rodando, sinc.data, qc]);

  const conferir = useMutation({
    // Sempre a leitura completa: a de alterações depende do Log de Alterações
    // ligado no Sankhya e, sem ele, não enxerga quem foi inativado.
    mutationFn: () => sincronizarVendedores(true),
    onMutate: limparMensagens,
    onSuccess: (d) => {
      estavaRodando.current = true;
      qc.setQueryData(['vendedores-erp-sinc'], d);
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível conferir no Sankhya')),
  });

  const definirTodos = useMutation({
    mutationFn: ({ v, todos }: { v: VendedorErp; todos: boolean }) =>
      definirCarteiraVendedor(v.codvend, todos),
    onMutate: limparMensagens,
    onSuccess: async (_d, { v, todos }) => {
      await qc.invalidateQueries({ queryKey: ['carteira-vendedores'] });
      setAviso(`${v.nome} agora vê ${todos ? 'todos os clientes' : 'só a própria carteira'}.`);
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível alterar a carteira')),
  });

  const alternar = useMutation({
    mutationFn: ({ v, ativar }: { v: VendedorErp; ativar: boolean }) =>
      ativar ? reativarVendedor(v.codvend) : desativarVendedor(v.codvend),
    onMutate: limparMensagens,
    onSuccess: (_d, { v, ativar }) => {
      qc.invalidateQueries({ queryKey: ['vendedores-acessos'] });
      setAviso(`Acesso de ${v.nome} ${ativar ? 'reativado' : 'desativado'}.`);
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível alterar o acesso')),
  });

  const todosClientes = useMemo(
    () => new Set(carteira.data?.todos_clientes ?? []),
    [carteira.data],
  );
  const acessoPor = useMemo(
    () => new Map((acessos.data ?? []).map((a) => [a.codvend, a])),
    [acessos.data],
  );
  const todos = useMemo(() => lista.data ?? [], [lista.data]);
  const tipos = useMemo(
    () => [...new Set(todos.map((v) => v.tipo ?? 0))].sort((a, b) => nomeTipo(a).localeCompare(nomeTipo(b), 'pt-BR')),
    [todos],
  );
  const empresas = useMemo(
    () =>
      [...new Map(todos.filter((v) => v.codemp).map((v) => [v.codemp as number, v.nome_empresa]))].sort(
        (a, b) => a[0] - b[0],
      ),
    [todos],
  );

  const termo = semAcento(busca);
  // A lista da busca oferece só quem passa pelos outros filtros.
  const candidatos = todos.filter((v) => {
    const a = acessoPor.get(v.codvend);
    return (
      naSituacao(v, situacao) &&
      (!tipo || String(v.tipo ?? 0) === tipo) &&
      (!empresa || String(v.codemp ?? 0) === empresa) &&
      (!filtroCarteira || todosClientes.has(v.codvend) === (filtroCarteira === 'todos')) &&
      (!filtroAcesso ||
        (filtroAcesso === 'indevido'
          ? acessoIndevido(v, a)
          : (a?.situacao ?? 'sem_acesso') === filtroAcesso))
    );
  });
  const linhas = candidatos.filter((v) =>
    escolhido !== null
      ? v.codvend === escolhido
      : !termo ||
        semAcento(
          [v.codvend, v.nome, v.nome_parceiro, v.email, v.email_usuario, v.nome_usuario, acessoPor.get(v.codvend)?.email].join(' '),
        ).includes(termo),
  );
  const indevidos = todos.filter((v) => acessoIndevido(v, acessoPor.get(v.codvend)));
  const filtrando =
    !!termo || escolhido !== null || !!tipo || situacao !== 'ativos' || !!filtroAcesso || !!filtroCarteira || !!empresa;

  function limpar() {
    setBusca('');
    setEscolhido(null);
    setTipo('');
    setSituacao('ativos');
    setFiltroAcesso('');
    setFiltroCarteira('');
    setEmpresa('');
  }

  return (
    <div className="page">
      <header className="page-header row">
        <div>
          <h1>Vendedores e compradores</h1>
          <p className="muted">
            Cadastro lido do Sankhya. Aqui você define quem acessa o B2B e quais clientes cada um vê.
          </p>
        </div>
        {podeGerenciar && sinc.data?.configurado ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={rodando || conferir.isPending}
            onClick={() => conferir.mutate()}
          >
            {rodando ? 'Conferindo…' : 'Conferir no Sankhya'}
          </button>
        ) : null}
      </header>

      {sinc.data && !sinc.data.configurado ? (
        <p className="card muted">
          Configure a API Gateway do Sankhya em Configurações → Integrações para importar os
          vendedores.
        </p>
      ) : null}
      {sinc.data?.configurado ? (
        <p className="muted">
          {sinc.data.ultima_completa
            ? `Situação conferida no Sankhya em ${dataHora(sinc.data.ultima_completa)}.`
            : 'Situação ainda não conferida no Sankhya.'}
        </p>
      ) : null}
      {sinc.data?.ultima.erro && !rodando ? (
        <p className="error" role="alert">
          A última leitura do Sankhya falhou em {dataHora(sinc.data.ultima.terminado_em)}:{' '}
          {sinc.data.ultima.erro}
        </p>
      ) : null}

      {indevidos.length ? (
        <div className="card aviso-acesso" role="status">
          <p>
            <strong>
              {indevidos.length === 1
                ? `${indevidos[0].nome} está inativo no Sankhya, mas ainda tem acesso ao B2B.`
                : `${indevidos.length} pessoas estão inativas no Sankhya, mas ainda têm acesso ao B2B.`}
            </strong>{' '}
            Inativar no Sankhya não tira o acesso: desative por aqui.
          </p>
          {filtroAcesso !== 'indevido' ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                limpar();
                setSituacao('todos');
                setFiltroAcesso('indevido');
              }}
            >
              Ver quem é
            </button>
          ) : null}
        </div>
      ) : null}

      {erro ? <p className="error" role="alert">{erro}</p> : null}
      {aviso ? <p className="status-ok" role="status">{aviso}</p> : null}

      <div className="toolbar filtros card">
        <SelecaoBusca
          rotulo="Buscar"
          opcoes={candidatos.map(opcaoVendedor)}
          valor={escolhido}
          aoMudar={setEscolhido}
          texto={busca}
          aoDigitar={setBusca}
          dica="Nome, código ou e-mail"
        />
        <label>
          Tipo
          <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos</option>
            {tipos.map((t) => (
              <option key={t} value={t}>
                {nomeTipo(t)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Situação
          <select value={situacao} onChange={(e) => setSituacao(e.target.value as SituacaoVendedor)}>
            {SITUACOES.map((s) => (
              <option key={s.valor} value={s.valor}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Acesso ao B2B
          <select value={filtroAcesso} onChange={(e) => setFiltroAcesso(e.target.value as FiltroAcesso)}>
            <option value="">Todos</option>
            <option value="ativo">Com acesso</option>
            <option value="convidado">Convidados</option>
            <option value="sem_acesso">Sem acesso</option>
            <option value="desativado">Acesso desativado</option>
            <option value="indevido">Inativo no Sankhya, com acesso</option>
          </select>
        </label>
        <label>
          Carteira
          <select
            value={filtroCarteira}
            onChange={(e) => setFiltroCarteira(e.target.value as typeof filtroCarteira)}
          >
            <option value="">Todas</option>
            <option value="propria">Própria</option>
            <option value="todos">Todos os clientes</option>
          </select>
        </label>
        {empresas.length > 1 ? (
          <label>
            Empresa
            <select value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
              <option value="">Todas</option>
              {empresas.map(([cod, nome]) => (
                <option key={cod} value={cod}>
                  {cod}
                  {nome ? ` - ${nome}` : ''}
                </option>
              ))}
              {todos.some((v) => !v.codemp) ? <option value="0">Sem empresa</option> : null}
            </select>
          </label>
        ) : null}
        {filtrando ? (
          <button type="button" className="btn" onClick={limpar}>
            Limpar filtros
          </button>
        ) : null}
      </div>

      {lista.isLoading ? <p className="muted">Carregando…</p> : null}
      {lista.error || acessos.error || carteira.error ? (
        <p className="error" role="alert">
          Não foi possível carregar{' '}
          {lista.error ? 'os vendedores' : acessos.error ? 'os acessos' : 'as carteiras'}. Recarregue a
          página.
        </p>
      ) : null}

      {lista.data ? (
        <>
          <p>
            <strong>{linhas.length}</strong> de {todos.length}{' '}
            {todos.length === 1 ? 'cadastro' : 'cadastros'}
          </p>
          <div className="table-wrap tabela-cartoes">
            <table>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>Tipo</th>
                  <th>Contato</th>
                  <th>Situação no Sankhya</th>
                  <th>Carteira</th>
                  <th>Acesso ao B2B</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((v) => (
                  <tr key={v.codvend}>
                    <td>
                      <strong>{v.nome}</strong>
                      <small className="muted">
                        Código {v.codvend}
                        {v.codemp ? `, empresa ${v.codemp}` : ''}
                      </small>
                    </td>
                    <td data-rotulo="Tipo">
                      {v.tipo ? <span className="badge">{nomeTipo(v.tipo)}</span> : <span className="muted">Sem tipo</span>}
                    </td>
                    <td data-rotulo="Contato">
                      {v.email || v.email_usuario || <span className="muted">Sem e-mail</span>}
                      {v.nome_usuario ? (
                        <small className="muted">Usuário {v.nome_usuario}</small>
                      ) : null}
                    </td>
                    <td data-rotulo="Situação no Sankhya">
                      <CelulaSituacao v={v} />
                    </td>
                    <td data-rotulo="Carteira">
                      <CelulaCarteira
                        nome={v.nome}
                        todos={
                          definirTodos.isPending && definirTodos.variables?.v.codvend === v.codvend
                            ? definirTodos.variables.todos
                            : todosClientes.has(v.codvend)
                        }
                        podeGerenciar={podeGerenciar && !!carteira.data}
                        ocupado={definirTodos.isPending}
                        aoMudar={(t) => definirTodos.mutate({ v, todos: t })}
                      />
                    </td>
                    <td data-rotulo="Acesso ao B2B">
                      <CelulaAcesso
                        vendedor={v}
                        acesso={acessoPor.get(v.codvend)}
                        podeGerenciar={podeGerenciar && !!acessos.data}
                        ocupado={alternar.isPending}
                        aoConvidar={() => {
                          limparMensagens();
                          setConvidando(v);
                        }}
                        aoAlternar={async (ativar) => {
                          const acao = ativar ? 'Reativar' : 'Desativar';
                          if (await confirmar({ titulo: `${acao} o acesso de ${v.nome}?`, acao, perigo: !ativar })) {
                            alternar.mutate({ v, ativar });
                          }
                        }}
                      />
                    </td>
                  </tr>
                ))}
                {linhas.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="muted">
                      {todos.length ? 'Nenhum cadastro com esses filtros.' : 'Nenhum vendedor importado do Sankhya.'}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <p className="muted mt-3">
            Carteira própria: clientes em que a pessoa é vendedor ou assessor no Sankhya. Quem é
            promotor no Sankhya já vê todos.
          </p>
        </>
      ) : null}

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

function CelulaSituacao({ v }: { v: VendedorErp }) {
  if (v.removido_no_erp) return <span className="status-blocked">Removido do Sankhya</span>;
  if (v.erro_leitura) {
    return (
      <>
        <span>Desconhecida</span>
        <small className="muted">{v.erro_leitura}</small>
      </>
    );
  }
  return v.ativo ? (
    <span className="status-ok">Ativo</span>
  ) : (
    <span className="status-blocked">Inativo</span>
  );
}

function CelulaCarteira({
  nome,
  todos,
  podeGerenciar,
  ocupado,
  aoMudar,
}: {
  nome: string;
  todos: boolean;
  podeGerenciar: boolean;
  ocupado: boolean;
  aoMudar: (todos: boolean) => void;
}) {
  if (!podeGerenciar) return <>{todos ? 'Todos os clientes' : 'Própria'}</>;
  return (
    <select
      aria-label={`Carteira de ${nome}`}
      value={todos ? 'todos' : 'propria'}
      disabled={ocupado}
      onChange={(e) => aoMudar(e.target.value === 'todos')}
    >
      <option value="propria">Própria</option>
      <option value="todos">Todos os clientes</option>
    </select>
  );
}

const ROTULO_ACESSO: Record<AcessoVendedor['situacao'], string> = {
  sem_acesso: 'Sem acesso',
  convidado: 'Convidado',
  ativo: 'Com acesso',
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
  const rotuloConvite =
    situacao === 'sem_acesso' ? 'Convidar' : situacao === 'ativo' ? 'Novo convite' : 'Reenviar';
  const podeConvidar = vendedor.ativo && !vendedor.removido_no_erp && situacao !== 'desativado';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span
        className={situacao === 'ativo' ? 'status-ok' : situacao === 'desativado' ? 'status-blocked' : 'muted'}
      >
        {vencido ? 'Convite vencido' : ROTULO_ACESSO[situacao]}
        {acesso?.email && situacao !== 'sem_acesso' ? (
          <small className="muted">{acesso.email}</small>
        ) : null}
      </span>
      {podeGerenciar && podeConvidar ? (
        <button
          type="button"
          className="btn"
          onClick={aoConvidar}
          disabled={ocupado}
          aria-label={`${rotuloConvite}: ${vendedor.nome}`}
        >
          {rotuloConvite}
        </button>
      ) : null}
      {podeGerenciar && acesso && situacao !== 'sem_acesso' ? (
        <button
          type="button"
          className="btn"
          onClick={() => aoAlternar(situacao === 'desativado')}
          disabled={ocupado}
          aria-label={`${situacao === 'desativado' ? 'Reativar' : 'Desativar'} o acesso de ${vendedor.nome}`}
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
    <Dialog open onOpenChange={(aberto) => (!aberto ? aoFechar() : undefined)}>
      <DialogContent>
        <form className="grid gap-4" onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>Convidar {vendedor.nome}</DialogTitle>
            <DialogDescription>
              O vendedor recebe um link por e-mail para criar a senha. Depois, entra no app e na loja
              com este e-mail. O link vale por 7 dias e um convite novo invalida o anterior.
            </DialogDescription>
          </DialogHeader>
          <div className="form-grid">
            <label>
              E-mail
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
          </div>
          {erro ? (
            <p className="error" role="alert">
              {erro}
            </p>
          ) : null}
          <DialogFooter className="gap-2">
            <button type="button" className="btn" onClick={aoFechar}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={enviar.isPending || !email.trim()}>
              {enviar.isPending ? 'Enviando…' : 'Enviar convite'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
