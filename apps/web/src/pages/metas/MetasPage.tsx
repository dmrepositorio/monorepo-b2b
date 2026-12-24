import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { SelecaoBusca, semAcento } from '@/components/ui/selecao-busca';
import { MESES } from '@/lib/metas';
import { moeda } from '@/lib/moeda';
import { opcaoVendedor, TIPOS_VENDEDOR } from '@/lib/vendedores';
import { apiErrorMessage, listMetas, listVendedoresErp, salvarMetas, type MetaMes } from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';
import { GerarMetas } from './GerarMetas';
import { anoAtual, curto, limitesAno, type LinhaMetas } from './linhas';
import { MetasVendedor } from './MetasVendedor';
import { NovaMeta } from './NovaMeta';

const SEM_META: MetaMes[] = MESES.map(() => ({ valor: 0, percentual: 0, editavel: true }));

/** Metas de venda do ano por vendedor, como as Metas Simplificadas do Sankhya. */
export default function MetasPage() {
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const podeEditar =
    user?.perfil === 'admin' || !!user?.permissoes?.includes('admin.metas.gerenciar');

  const [ano, setAno] = useState(anoAtual);
  const [busca, setBusca] = useState('');
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const [tipo, setTipo] = useState('');
  const [situacao, setSituacao] = useState<'ativos' | 'inativos' | 'todos'>('ativos');
  const [comMeta, setComMeta] = useState<'todos' | 'com' | 'sem'>('todos');
  const [aberto, setAberto] = useState<LinhaMetas | null>(null);
  const [gerando, setGerando] = useState(false);
  const [nova, setNova] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [min, max] = limitesAno();

  const vendedores = useQuery({
    queryKey: ['vendedores-erp', 'todos-metas'],
    queryFn: () => listVendedoresErp({ situacao: 'todos' }),
  });
  const metas = useQuery({ queryKey: ['metas', ano], queryFn: () => listMetas(ano) });

  const gravar = useMutation({
    mutationFn: salvarMetas,
    onMutate: () => setAviso(null),
    onSuccess: (d, p) => qc.setQueryData(['metas', p.ano], d),
    // Os valores podem ter mudado no Sankhya: relê antes da nova tentativa.
    onError: (_e, p) => qc.invalidateQueries({ queryKey: ['metas', p.ano] }),
  });
  const gravarAno = (a: number, m: Parameters<typeof salvarMetas>[0]['metas']) =>
    gravar.mutateAsync({ ano: a, metas: m });

  const todas = useMemo<LinhaMetas[]>(() => {
    const porVend = new Map((metas.data?.vendedores ?? []).map((m) => [m.codvend, m.meses]));
    const montar = (codvend: number, nome: string, t: number | null, ativo: boolean): LinhaMetas => {
      const meses = porVend.get(codvend) ?? SEM_META;
      return { codvend, nome, tipo: t, ativo, meses, total: meses.reduce((s, m) => s + m.valor, 0) };
    };
    const linhas = (vendedores.data ?? []).map((v) =>
      montar(v.codvend, v.nome, v.tipo, v.ativo && !v.removido_no_erp),
    );
    const conhecidos = new Set(linhas.map((l) => l.codvend));
    for (const cod of porVend.keys()) {
      if (conhecidos.has(cod)) continue;
      // Fora do cadastro de vendedores: aparece para não esconder a meta.
      const l = montar(cod, `Vendedor ${cod}`, null, true);
      if (l.total > 0) linhas.push(l);
    }
    return linhas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [vendedores.data, metas.data]);

  const candidatas = todas.filter(
    (l) =>
      (!tipo || String(l.tipo ?? 0) === tipo) &&
      (situacao === 'todos' || l.ativo === (situacao === 'ativos')) &&
      (comMeta === 'todos' || l.total > 0 === (comMeta === 'com')),
  );
  const termo = semAcento(busca);
  const linhas = candidatas.filter((l) =>
    escolhido !== null ? l.codvend === escolhido : !termo || semAcento(`${l.codvend} ${l.nome}`).includes(termo),
  );
  const naLista = new Set(linhas.map((l) => l.codvend));
  const porMes = MESES.map((_, i) => linhas.reduce((s, l) => s + l.meses[i].valor, 0));
  const total = porMes.reduce((s, v) => s + v, 0);
  const comValor = linhas.filter((l) => l.total > 0).length;
  const tipos = [...new Set(todas.map((l) => l.tipo ?? 0))].sort((a, b) => a - b);
  const filtrando =
    !!termo || escolhido !== null || !!tipo || situacao !== 'ativos' || comMeta !== 'todos';
  const primeiro = metas.data?.primeiro_mes_editavel ?? 13;
  const mesCorrente = ano === anoAtual() ? new Date().getMonth() : -1;
  const cadastro = new Map((vendedores.data ?? []).map((v) => [v.codvend, v]));

  function irPara(a: number) {
    setAno(a);
    setAviso(null);
  }

  return (
    <div className="page">
      <header className="page-header row">
        <div>
          <h1>Metas dos vendedores</h1>
          <p className="muted">
            As mesmas metas da tela Metas Simplificadas de Vendas do Sankhya. Clique no vendedor para
            ver os meses{podeEditar ? ' e alterar' : ''}.
          </p>
        </div>
        {podeEditar && primeiro <= 12 ? (
          <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn"
            disabled={!linhas.length || !vendedores.data}
            onClick={() => {
              setAviso(null);
              setGerando(true);
            }}
          >
            Gerar metas
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!vendedores.data}
            onClick={() => {
              setAviso(null);
              setNova(true);
            }}
          >
            Nova meta
          </button>
          </div>
        ) : null}
      </header>

      <div className="toolbar card">
        <div className="flex items-end gap-1.5">
          <button
            type="button"
            className="btn"
            aria-label="Ano anterior"
            disabled={ano <= min}
            onClick={() => irPara(ano - 1)}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </button>
          <label style={{ minWidth: 0 }}>
            Ano
            <select value={ano} onChange={(e) => irPara(Number(e.target.value))}>
              {Array.from({ length: max - min + 1 }, (_, i) => max - i).map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn"
            aria-label="Próximo ano"
            disabled={ano >= max}
            onClick={() => irPara(ano + 1)}
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <SelecaoBusca
          rotulo="Vendedor"
          opcoes={candidatas.map((l) => {
            const v = cadastro.get(l.codvend);
            return v ? opcaoVendedor(v) : { valor: l.codvend, nome: l.nome };
          })}
          valor={escolhido}
          aoMudar={setEscolhido}
          texto={busca}
          aoDigitar={setBusca}
          dica="Nome ou código"
        />
        <label>
          Meta
          <select value={comMeta} onChange={(e) => setComMeta(e.target.value as typeof comMeta)}>
            <option value="todos">Com e sem meta</option>
            <option value="com">Com meta no ano</option>
            <option value="sem">Sem meta no ano</option>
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
              setEscolhido(null);
              setTipo('');
              setSituacao('ativos');
              setComMeta('todos');
            }}
          >
            Limpar filtros
          </button>
        ) : null}
      </div>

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
      {aviso ? <p className="status-ok" role="status">{aviso}</p> : null}

      {metas.data && !vendedores.isLoading ? (
        <>
          <p>
            <strong>{comValor}</strong> de {linhas.length} {linhas.length === 1 ? 'vendedor' : 'vendedores'} com
            meta em {ano}, total <strong>{moeda(total)}</strong>
            {primeiro > 12 ? '. Ano encerrado, só para consulta.' : ''}
          </p>
          <div className="table-wrap tabela-metas" tabIndex={0} role="region" aria-label={`Metas de ${ano}`}>
            <table>
              <thead>
                <tr>
                  <th>Vendedor</th>
                  {MESES.map((m, i) => (
                    <th key={m} className={i === mesCorrente ? 'col-mes mes-atual' : 'col-mes'}>
                      <abbr title={m} className="no-underline">{m.slice(0, 3)}</abbr>
                    </th>
                  ))}
                  <th>Ano</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.codvend} onClick={() => setAberto(l)}>
                    <td>
                      <button
                        type="button"
                        className="cursor-pointer border-0 bg-transparent p-0 text-left font-semibold text-foreground underline-offset-4 hover:underline"
                        aria-label={`Metas de ${l.nome}`}
                      >
                        {l.nome}
                      </button>
                      <small className="muted block text-[13px]">
                        Código {l.codvend}
                        {l.ativo ? '' : ', inativo'}
                      </small>
                    </td>
                    {l.meses.map((m, i) => (
                      <td key={MESES[i]} className={i === mesCorrente ? 'col-mes mes-atual' : 'col-mes'}>
                        {m.valor > 0 ? curto(m.valor) : <span className="muted">–</span>}
                      </td>
                    ))}
                    <td>{l.total > 0 ? <strong>{curto(l.total)}</strong> : <span className="muted">Sem meta</span>}</td>
                  </tr>
                ))}
                {linhas.length === 0 ? (
                  <tr style={{ cursor: 'default' }}>
                    <td colSpan={14} className="muted">
                      Nenhum vendedor com esses filtros.
                    </td>
                  </tr>
                ) : null}
              </tbody>
              {linhas.length > 1 ? (
                <tfoot>
                  <tr>
                    <td>Total</td>
                    {porMes.map((v, i) => (
                      <td key={MESES[i]} className={i === mesCorrente ? 'col-mes mes-atual' : 'col-mes'}>
                        {v > 0 ? curto(v) : '–'}
                      </td>
                    ))}
                    <td>{curto(total)}</td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        </>
      ) : null}

      {aberto ? (
        <MetasVendedor
          linha={aberto}
          anoInicial={ano}
          podeEditar={podeEditar}
          gravar={gravarAno}
          aoFechar={() => setAberto(null)}
        />
      ) : null}
      {nova ? (
        <NovaMeta
          ano={ano}
          primeiroEditavel={primeiro}
          linhas={todas.filter((l) => l.ativo)}
          inicial={linhas.length === 1 ? linhas[0].codvend : null}
          gravar={gravarAno}
          aoFechar={() => setNova(false)}
          aoGravar={(m) => {
            setNova(false);
            setAviso(m);
          }}
        />
      ) : null}
      {gerando ? (
        <GerarMetas
          ano={ano}
          primeiroEditavel={primeiro}
          linhas={linhas}
          foraDaLista={todas.filter((l) => !naLista.has(l.codvend))}
          gravar={gravarAno}
          aoFechar={() => setGerando(false)}
          aoGravar={(m) => {
            setGerando(false);
            setAviso(m);
          }}
        />
      ) : null}
    </div>
  );
}
