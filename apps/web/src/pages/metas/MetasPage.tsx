import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  apiErrorMessage,
  definirMeta,
  listMetas,
  listVendedoresErp,
  removerMeta,
} from '../../lib/api';
import { podeVer } from '../../lib/menu';
import { useAuthStore } from '../../store/auth.store';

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

type Linha = { codvend: number; nome: string; ativo: boolean; meta: number | null };

/**
 * Metas de venda por vendedor e mês, cadastradas no B2B. Substituem a meta da
 * Social no ERP, que o Sankhya padrão não tem. O app e a loja mostram o
 * realizado contra este valor.
 */
export default function MetasPage() {
  const user = useAuthStore((s) => s.user);
  const podeEditar = podeVer(user, 'admin.usuarios.gerenciar');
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
    const porVend = new Map((metas.data ?? []).map((m) => [m.codvend, m.valor]));
    const lista: Linha[] = [];
    const vistos = new Set<number>();
    for (const v of vendedores.data ?? []) {
      const meta = porVend.get(v.codvend) ?? null;
      const ativo = v.ativo && !v.removido_no_erp;
      // Inativo só aparece se já tem meta no mês.
      if (!ativo && meta === null) continue;
      lista.push({ codvend: v.codvend, nome: v.nome, ativo, meta });
      vistos.add(v.codvend);
    }
    for (const m of metas.data ?? []) {
      if (!vistos.has(m.codvend)) {
        lista.push({ codvend: m.codvend, nome: `Vendedor ${m.codvend}`, ativo: false, meta: m.valor });
      }
    }
    const termo = busca.trim().toUpperCase();
    return lista
      .filter((l) => !termo || `${l.codvend} ${l.nome}`.toUpperCase().includes(termo))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [vendedores.data, metas.data, busca]);

  const total = (metas.data ?? []).reduce((s, m) => s + m.valor, 0);

  return (
    <div className="page">
      <header className="page-header">
        <h1>Metas dos vendedores</h1>
        <p className="muted">
          Meta de venda de cada vendedor no mês. O app e a loja comparam o faturado com este valor.
          Sem meta, o vendedor fica sem o acompanhamento do mês.
        </p>
      </header>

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

      {!mesValido ? <p className="error">Escolha um mês.</p> : null}
      {vendedores.isLoading || metas.isLoading ? <p className="muted">Carregando…</p> : null}
      {vendedores.error ? (
        <p className="error">
          Não foi possível carregar os vendedores:{' '}
          {apiErrorMessage(vendedores.error, 'erro inesperado')}
        </p>
      ) : null}
      {metas.error ? (
        <p className="error">
          Não foi possível carregar as metas: {apiErrorMessage(metas.error, 'erro inesperado')}
        </p>
      ) : null}
      {!podeEditar ? (
        <p className="muted">Seu acesso permite ver as metas, mas não alterá-las.</p>
      ) : null}

      {vendedores.data && metas.data ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Vendedor</th>
                <th>Meta de {nomeMes(mes)} (R$)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <LinhaMeta key={`${mes}-${l.codvend}`} linha={l} mes={mes} podeEditar={podeEditar} />
              ))}
              {linhas.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">
                    Nenhum vendedor encontrado.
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

function LinhaMeta({ linha, mes, podeEditar }: { linha: Linha; mes: string; podeEditar: boolean }) {
  const qc = useQueryClient();
  const inicial = linha.meta != null ? String(linha.meta) : '';
  const [valor, setValor] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);

  useEffect(() => setValor(inicial), [inicial]);

  const numero = valor.trim() ? Number(valor.replace(',', '.')) : null;
  const invalido = numero !== null && (Number.isNaN(numero) || numero < 0);

  const atualizar = () => qc.invalidateQueries({ queryKey: ['metas', mes] });

  const salvar = useMutation({
    mutationFn: () => definirMeta(linha.codvend, mes, numero ?? 0),
    onMutate: () => {
      setErro(null);
      setSalvo(false);
    },
    onSuccess: () => {
      setSalvo(true);
      atualizar();
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível salvar a meta')),
  });

  const remover = useMutation({
    mutationFn: () => removerMeta(linha.codvend, mes),
    onMutate: () => {
      setErro(null);
      setSalvo(false);
    },
    onSuccess: atualizar,
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível apagar a meta')),
  });

  const ocupado = salvar.isPending || remover.isPending;

  return (
    <tr>
      <td>{linha.codvend}</td>
      <td>
        {linha.nome}
        {!linha.ativo ? (
          <>
            {' '}
            <span className="badge">inativo</span>
          </>
        ) : null}
      </td>
      <td>
        {podeEditar ? (
          <input
            aria-label={`Meta de ${linha.nome}`}
            type="number"
            min={0}
            step={0.01}
            value={valor}
            placeholder="Sem meta"
            onChange={(e) => {
              setValor(e.target.value);
              setSalvo(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && numero !== null && !invalido && valor !== inicial) {
                salvar.mutate();
              }
            }}
            style={{ maxWidth: 180 }}
          />
        ) : linha.meta != null ? (
          moeda(linha.meta)
        ) : (
          <span className="muted">Sem meta</span>
        )}
        {erro ? (
          <p className="error" role="alert" style={{ margin: '4px 0 0' }}>
            {erro}
          </p>
        ) : null}
        {salvo ? (
          <p className="status-ok" style={{ margin: '4px 0 0' }}>
            Salvo.
          </p>
        ) : null}
      </td>
      <td>
        {podeEditar ? (
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-primary"
              aria-label={`Salvar meta de ${linha.nome}`}
              disabled={ocupado || numero === null || invalido || valor === inicial}
              onClick={() => salvar.mutate()}
            >
              Salvar
            </button>
            {linha.meta != null ? (
              <button
                type="button"
                className="btn"
                aria-label={`Apagar meta de ${linha.nome}`}
                disabled={ocupado}
                onClick={() => {
                  if (window.confirm(`Apagar a meta de ${linha.nome} em ${nomeMes(mes)}?`)) {
                    remover.mutate();
                  }
                }}
              >
                Apagar
              </button>
            ) : null}
          </div>
        ) : null}
      </td>
    </tr>
  );
}
