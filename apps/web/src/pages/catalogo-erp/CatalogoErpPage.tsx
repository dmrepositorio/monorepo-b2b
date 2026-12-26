import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  apiErrorMessage,
  getEspelhoProdutos,
  getLocaisVenda,
  salvarLocaisVenda,
  sincronizarEspelho,
  type StatusEspelho,
} from '../../lib/api';
import { confirmar } from '@/lib/dialogos';
import CargaEscopoCard from './CargaEscopoCard';

const dataHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';

const inteiro = (n: number) => n.toLocaleString('pt-BR');

function resumo(s: StatusEspelho | null, nome: string) {
  if (!s || !s.iniciado_em) return `${nome}: ainda não carregado.`;
  if (s.rodando) return `${nome}: carregando desde ${dataHora(s.iniciado_em)} (${inteiro(s.lidos)} lidos)…`;
  if (s.erro) return `${nome}: a última carga falhou em ${dataHora(s.terminado_em)}: ${s.erro}`;
  const tipo =
    s.tipo === 'completa' ? 'carga completa' : s.tipo === 'alteracoes' ? 'carga das alterações' : 'carga';
  return (
    `${nome}: última ${tipo} em ${dataHora(s.terminado_em)}, ${inteiro(s.lidos)} lidos, ` +
    `${inteiro(s.gravados)} gravados` +
    (s.removidos ? `, ${inteiro(s.removidos)} removidos` : '') +
    '.'
  );
}

/**
 * Catálogo do ERP: o espelho de produtos e saldo que o B2B guarda (lido pela
 * API Gateway) e os locais de estoque que contam como à venda.
 */
export default function CatalogoErpPage() {
  return (
    <div className="page">
      <header className="page-header">
        <h1>Catálogo do ERP</h1>
        <p className="muted">
          Produtos e saldo copiados do ERP pela API Gateway do Sankhya. A loja e o app buscam
          nesta cópia, que se atualiza sozinha; use os botões para forçar uma carga.
        </p>
      </header>
      <CartaoEspelho />
      <CargaEscopoCard />
      <CartaoLocaisVenda />
    </div>
  );
}

function CartaoEspelho() {
  const qc = useQueryClient();
  const [erro, setErro] = useState<string | null>(null);
  const espelho = useQuery({
    queryKey: ['espelho-produtos'],
    queryFn: getEspelhoProdutos,
    refetchInterval: (q) =>
      q.state.data?.ultima?.rodando || q.state.data?.ultima_estoque?.rodando ? 3000 : false,
  });

  const sincronizar = useMutation({
    mutationFn: sincronizarEspelho,
    onMutate: () => setErro(null),
    onSuccess: (d) => {
      qc.setQueryData(['espelho-produtos'], d);
      // A carga começa em segundo plano: relê logo para pegar o "rodando".
      setTimeout(() => qc.invalidateQueries({ queryKey: ['espelho-produtos'] }), 800);
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível iniciar a carga')),
  });

  const d = espelho.data;
  const produtosRodando = !!d?.ultima?.rodando;
  const estoqueRodando = !!d?.ultima_estoque?.rodando;
  const bloqueado = !d?.configurado || sincronizar.isPending;

  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>Espelho de produtos e saldo</h2>
      {espelho.isLoading ? <p className="muted">Carregando…</p> : null}
      {espelho.error ? (
        <p className="error" role="alert">
          Não foi possível carregar o estado do espelho:{' '}
          {apiErrorMessage(espelho.error, 'erro inesperado')}
        </p>
      ) : null}
      {d && !d.configurado ? (
        <p className="error" role="alert">
          A API Gateway do Sankhya não está configurada. Configure em Configurações → Integrações.
        </p>
      ) : null}
      {d ? (
        <>
          <dl style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 40px', margin: '4px 0 12px' }}>
            <Numero rotulo="Produtos" valor={inteiro(d.produtos)} destaque />
            <Numero rotulo="Linhas de saldo" valor={inteiro(d.estoque)} destaque />
            <Numero rotulo="Última carga completa" valor={dataHora(d.ultima_completa)} />
            <Numero rotulo="Último saldo" valor={dataHora(d.ultimo_estoque)} />
          </dl>
          <p className={d.ultima?.erro ? 'error' : 'muted'}>{resumo(d.ultima, 'Produtos')}</p>
          <p className={d.ultima_estoque?.erro ? 'error' : 'muted'}>
            {resumo(d.ultima_estoque, 'Saldo')}
          </p>
        </>
      ) : null}
      {erro ? (
        <p className="error" role="alert">
          {erro}
        </p>
      ) : null}
      <div className="form-actions" style={{ justifyContent: 'flex-start' }}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={bloqueado || produtosRodando}
          onClick={() => sincronizar.mutate({})}
          title="Traz só o que mudou desde a última carga"
        >
          {produtosRodando ? 'Carregando…' : 'Atualizar produtos'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={bloqueado || produtosRodando}
          onClick={async () => {
            if (
              await confirmar({
                titulo: 'Reler todos os produtos do ERP?',
                descricao: 'Leva alguns minutos.',
                acao: 'Reler tudo',
              })
            ) {
              sincronizar.mutate({ completa: true });
            }
          }}
        >
          Carga completa
        </button>
        <button
          type="button"
          className="btn"
          disabled={bloqueado || estoqueRodando}
          onClick={() => sincronizar.mutate({ estoque: true })}
        >
          {estoqueRodando ? 'Relendo saldo…' : 'Reler saldo'}
        </button>
      </div>
    </section>
  );
}

function Numero({ rotulo, valor, destaque }: { rotulo: string; valor: string; destaque?: boolean }) {
  return (
    <div>
      <dt className="muted" style={{ fontSize: 12 }}>
        {rotulo}
      </dt>
      <dd style={{ margin: '2px 0 0', fontSize: destaque ? 24 : 15, fontWeight: destaque ? 700 : 500 }}>
        {valor}
      </dd>
    </div>
  );
}

/** "1, 2 5" → [1, 2, 5]; null se algum pedaço não é inteiro ≥ 0. */
function lerLocais(texto: string): number[] | null {
  const partes = texto.split(/[\s,;]+/).filter(Boolean);
  const nums = partes.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0)) return null;
  return [...new Set(nums)];
}

function CartaoLocaisVenda() {
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ['locais-venda'], queryFn: getLocaisVenda });
  const [todos, setTodos] = useState(true);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (!config.data) return;
    setTodos(config.data.todos);
    setTexto(config.data.locais.join(', '));
  }, [config.data]);

  const salvar = useMutation({
    mutationFn: (locais: number[]) => salvarLocaisVenda(locais),
    onMutate: () => {
      setErro(null);
      setAviso(null);
    },
    onSuccess: (d) => {
      qc.setQueryData(['locais-venda'], d);
      setAviso(d.todos ? 'Salvo: todos os locais contam como à venda.' : 'Salvo.');
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível salvar os locais')),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (todos) {
      salvar.mutate([]);
      return;
    }
    const locais = lerLocais(texto);
    if (!locais) {
      setErro('Use códigos de local inteiros, separados por vírgula.');
      return;
    }
    if (!locais.length) {
      setErro('Informe ao menos um local, ou escolha "Todos os locais".');
      return;
    }
    salvar.mutate(locais);
  }

  return (
    <form className="card" style={{ marginTop: 16 }} onSubmit={onSubmit}>
      <h2 style={{ marginTop: 0 }}>Locais de venda</h2>
      <p className="muted">
        Locais de estoque (CODLOCAL) cujo saldo aparece como disponível na loja e no app. O padrão
        é contar todos.
      </p>
      {config.error ? (
        <p className="error" role="alert">
          Não foi possível carregar os locais: {apiErrorMessage(config.error, 'erro inesperado')}
        </p>
      ) : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <label className="inline-check">
          <input
            type="radio"
            name="locais"
            checked={todos}
            onChange={() => {
              setTodos(true);
              setAviso(null);
            }}
          />
          Todos os locais
        </label>
        <label className="inline-check">
          <input
            type="radio"
            name="locais"
            checked={!todos}
            onChange={() => {
              setTodos(false);
              setAviso(null);
            }}
          />
          Só estes locais
        </label>
      </div>
      {!todos ? (
        <div className="form-grid" style={{ marginTop: 8 }}>
          <label>
            Códigos dos locais
            <input
              value={texto}
              onChange={(e) => {
                setTexto(e.target.value);
                setAviso(null);
              }}
              placeholder="Ex.: 1, 2, 101"
            />
            <small className="muted">Separe por vírgula.</small>
          </label>
        </div>
      ) : null}
      {erro ? (
        <p className="error" role="alert">
          {erro}
        </p>
      ) : null}
      {aviso ? <p className="status-ok">{aviso}</p> : null}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={salvar.isPending || !config.data}>
          {salvar.isPending ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
    </form>
  );
}
