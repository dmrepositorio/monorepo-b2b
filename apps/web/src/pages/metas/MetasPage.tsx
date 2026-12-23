import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { confirmar } from '@/lib/dialogos';
import { lerMoeda, moeda } from '@/lib/moeda';
import { TIPOS_VENDEDOR } from '@/lib/vendedores';
import { apiErrorMessage, listMetas, listVendedoresErp, salvarMeta } from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

function mesAtual() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function somarMes(mes: string, n: number) {
  const [a, m] = mes.split('-').map(Number);
  const d = new Date(a, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function nomeMes(mes: string) {
  const [a, m] = mes.split('-').map(Number);
  return new Date(a, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

type Linha = {
  codvend: number;
  nome: string;
  tipo: number | null;
  ativo: boolean;
  meta: number;
  editavel: boolean;
};

/** Metas de venda por vendedor no mês, lidas e gravadas no Sankhya. */
export default function MetasPage() {
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const podeEditar =
    user?.perfil === 'admin' || !!user?.permissoes?.includes('admin.metas.gerenciar');

  const [mes, setMes] = useState(mesAtual);
  const [busca, setBusca] = useState('');
  const [tipo, setTipo] = useState('');
  const [situacao, setSituacao] = useState<'ativos' | 'inativos' | 'todos'>('ativos');
  const [comMeta, setComMeta] = useState<'todos' | 'com' | 'sem'>('todos');
  const [editando, setEditando] = useState<Linha | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const mesValido = MES.test(mes);

  const vendedores = useQuery({
    queryKey: ['vendedores-erp', 'todos-metas'],
    queryFn: () => listVendedoresErp({ situacao: 'todos' }),
  });
  const metas = useQuery({
    queryKey: ['metas', mes],
    queryFn: () => listMetas({ mes }),
    enabled: mesValido,
  });

  const gravar = useMutation({
    mutationFn: salvarMeta,
    onMutate: () => {
      setAviso(null);
      setErro(null);
    },
    // Com erro também: o valor pode ter mudado no Sankhya.
    onSettled: (_d, _e, p) => qc.invalidateQueries({ queryKey: ['metas', p.mes] }),
  });

  const todas = useMemo<Linha[]>(() => {
    const porVend = new Map((metas.data ?? []).map((m) => [m.codvend, m]));
    const linhas: Linha[] = (vendedores.data ?? []).map((v) => ({
      codvend: v.codvend,
      nome: v.nome,
      tipo: v.tipo,
      ativo: v.ativo && !v.removido_no_erp,
      meta: porVend.get(v.codvend)?.valor ?? 0,
      editavel: porVend.get(v.codvend)?.editavel ?? true,
    }));
    const conhecidos = new Set(linhas.map((l) => l.codvend));
    for (const m of metas.data ?? []) {
      if (conhecidos.has(m.codvend) || m.valor <= 0) continue;
      // Fora do cadastro de vendedores: aparece para não esconder a meta.
      linhas.push({
        codvend: m.codvend,
        nome: `Vendedor ${m.codvend}`,
        tipo: null,
        ativo: true,
        meta: m.valor,
        editavel: m.editavel,
      });
    }
    return linhas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [vendedores.data, metas.data]);

  const termo = busca.trim().toUpperCase();
  const linhas = todas.filter(
    (l) =>
      (!termo || `${l.codvend} ${l.nome}`.toUpperCase().includes(termo)) &&
      (!tipo || String(l.tipo ?? 0) === tipo) &&
      (situacao === 'todos' || l.ativo === (situacao === 'ativos')) &&
      (comMeta === 'todos' || l.meta > 0 === (comMeta === 'com')),
  );
  const comValor = linhas.filter((l) => l.meta > 0);
  const total = comValor.reduce((s, l) => s + l.meta, 0);
  const tipos = [...new Set(todas.map((l) => l.tipo ?? 0))].sort((a, b) => a - b);
  const filtrando = !!termo || !!tipo || situacao !== 'ativos' || comMeta !== 'todos';
  const pronto = !!metas.data && !vendedores.isLoading;

  async function tirar(l: Linha) {
    const sim = await confirmar({
      titulo: `Tirar a meta de ${l.nome}?`,
      descricao: `${moeda(l.meta)} em ${nomeMes(mes)}. A meta fica zerada no Sankhya.`,
      acao: 'Tirar meta',
      perigo: true,
    });
    if (!sim) return;
    gravar.mutate(
      { codvend: l.codvend, mes, valor: 0, anterior: l.meta },
      {
        onSuccess: () => setAviso(`Meta de ${l.nome} retirada.`),
        onError: (e) => setErro(apiErrorMessage(e, 'Não foi possível tirar a meta')),
      },
    );
  }

  return (
    <div className="page">
      <header className="page-header">
        <h1>Metas dos vendedores</h1>
        <p className="muted">
          Meta de venda do mês, lida e gravada no Sankhya. O app e a loja comparam o faturado com
          este valor.
        </p>
      </header>

      <div className="toolbar card">
        <div className="flex items-end gap-1.5">
          <button
            type="button"
            className="btn"
            aria-label="Mês anterior"
            disabled={!mesValido}
            onClick={() => setMes(somarMes(mes, -1))}
          >
            ‹
          </button>
          <label>
            Mês
            <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
          </label>
          <button
            type="button"
            className="btn"
            aria-label="Próximo mês"
            disabled={!mesValido}
            onClick={() => setMes(somarMes(mes, 1))}
          >
            ›
          </button>
        </div>
        <label>
          Buscar
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nome ou código"
          />
        </label>
        <label>
          Meta
          <select value={comMeta} onChange={(e) => setComMeta(e.target.value as typeof comMeta)}>
            <option value="todos">Com e sem meta</option>
            <option value="com">Com meta</option>
            <option value="sem">Sem meta</option>
          </select>
        </label>
        <label>
          Tipo
          <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos</option>
            {tipos.map((t) => (
              <option key={t} value={t}>
                {t ? (TIPOS_VENDEDOR[t] ?? `Tipo ${t}`) : 'Sem tipo'}
              </option>
            ))}
          </select>
        </label>
        <label>
          Situação
          <select value={situacao} onChange={(e) => setSituacao(e.target.value as typeof situacao)}>
            <option value="ativos">Ativos</option>
            <option value="inativos">Inativos</option>
            <option value="todos">Todos</option>
          </select>
        </label>
        {filtrando ? (
          <button
            type="button"
            className="btn"
            onClick={() => {
              setBusca('');
              setTipo('');
              setSituacao('ativos');
              setComMeta('todos');
            }}
          >
            Limpar filtros
          </button>
        ) : null}
      </div>

      {!mesValido ? <p className="error" role="alert">Escolha um mês.</p> : null}
      {metas.isLoading || vendedores.isLoading ? <p className="muted">Carregando…</p> : null}
      {vendedores.error ? (
        <p className="error" role="alert">
          Não foi possível carregar os vendedores: {apiErrorMessage(vendedores.error, 'erro inesperado')}
        </p>
      ) : null}
      {metas.error ? (
        <p className="error" role="alert">
          Não foi possível carregar as metas: {apiErrorMessage(metas.error, 'erro inesperado')}
        </p>
      ) : null}
      {erro ? <p className="error" role="alert">{erro}</p> : null}
      {aviso ? <p className="status-ok" role="status">{aviso}</p> : null}

      {pronto ? (
        <>
          <p>
            <strong>{comValor.length}</strong> de {linhas.length}{' '}
            {linhas.length === 1 ? 'vendedor' : 'vendedores'} com meta em {nomeMes(mes)}, total{' '}
            <strong>{moeda(total)}</strong>
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Vendedor</th>
                  <th>Tipo</th>
                  <th>Meta do mês</th>
                  {podeEditar ? <th>Ações</th> : null}
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.codvend}>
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
                    <td>{l.tipo ? (TIPOS_VENDEDOR[l.tipo] ?? l.tipo) : '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {l.meta > 0 ? moeda(l.meta) : <span className="muted">Sem meta</span>}
                    </td>
                    {podeEditar ? (
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {l.editavel ? (
                          <>
                            <button
                              type="button"
                              className="btn"
                              aria-label={`${l.meta > 0 ? 'Alterar' : 'Definir'} meta de ${l.nome}`}
                              disabled={gravar.isPending}
                              onClick={() => {
                                setAviso(null);
                                setErro(null);
                                setEditando(l);
                              }}
                            >
                              {l.meta > 0 ? 'Alterar' : 'Definir meta'}
                            </button>{' '}
                            {l.meta > 0 ? (
                              <button
                                type="button"
                                className="btn"
                                aria-label={`Tirar meta de ${l.nome}`}
                                disabled={gravar.isPending}
                                onClick={() => tirar(l)}
                              >
                                Tirar
                              </button>
                            ) : null}
                          </>
                        ) : (
                          <span className="muted">Dividida no Sankhya, altere por lá</span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
                {linhas.length === 0 ? (
                  <tr>
                    <td colSpan={podeEditar ? 5 : 4} className="muted">
                      Nenhum vendedor com esses filtros.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {editando ? (
        <MetaModal
          linha={editando}
          mes={mes}
          aoFechar={() => setEditando(null)}
          gravar={(valor) =>
            gravar.mutateAsync({
              codvend: editando.codvend,
              mes,
              valor,
              // O valor mais recente: depois de um conflito, a lista já foi relida
              // e a mensagem mostrou quanto está no Sankhya.
              anterior: todas.find((l) => l.codvend === editando.codvend)?.meta ?? editando.meta,
            })
          }
          aoGravar={(valor) => {
            setAviso(`Meta de ${editando.nome} em ${nomeMes(mes)}: ${moeda(valor)}, gravada no Sankhya.`);
            setEditando(null);
          }}
        />
      ) : null}
    </div>
  );
}

function MetaModal({
  linha,
  mes,
  aoFechar,
  gravar,
  aoGravar,
}: {
  linha: Linha;
  mes: string;
  aoFechar: () => void;
  gravar: (valor: number) => Promise<unknown>;
  aoGravar: (valor: number) => void;
}) {
  const [texto, setTexto] = useState(
    linha.meta > 0 ? linha.meta.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '',
  );
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const valor = lerMoeda(texto);
    if (!valor) {
      setErro('Informe um valor maior que zero, como 150.000,00.');
      return;
    }
    setErro(null);
    setSalvando(true);
    try {
      await gravar(valor);
      aoGravar(valor);
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível gravar a meta'));
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(aberto) => (!aberto && !salvando ? aoFechar() : undefined)}>
      <DialogContent>
        <form onSubmit={enviar} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>Meta de {linha.nome}</DialogTitle>
            <DialogDescription>
              Valor para {nomeMes(mes)}, gravado no Sankhya.
            </DialogDescription>
          </DialogHeader>
          <label className="grid gap-1.5 text-sm">
            Meta do mês (R$)
            <input
              inputMode="decimal"
              autoComplete="off"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              aria-invalid={erro ? true : undefined}
              placeholder="150.000,00"
            />
          </label>
          {erro ? <p className="error" role="alert">{erro}</p> : null}
          <DialogFooter className="gap-2 sm:space-x-0">
            <button type="button" className="btn" onClick={aoFechar} disabled={salvando}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={salvando}>
              {salvando ? 'Gravando…' : 'Gravar no Sankhya'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
