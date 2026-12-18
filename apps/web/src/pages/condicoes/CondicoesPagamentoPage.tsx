import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  apiErrorMessage,
  listCondicoesPagamento,
  listNegociacoes,
  removerCondicaoPagamento,
  salvarCondicaoPagamento,
  type CondicaoPagamento,
} from '../../lib/api';

type Linha = {
  codtipvenda: number;
  descricao: string;
  /** Desconto que vale sem cadastro: a taxa da negociação no ERP. */
  descontoErp: number | null;
  ativaNoErp: boolean;
  condicao: CondicaoPagamento | null;
};

const moeda = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Campo vazio = null; texto que não é número = NaN (a linha avisa). */
function numero(texto: string): number | null {
  const t = texto.trim();
  if (!t) return null;
  return Number(t.replace(',', '.'));
}

/**
 * Condições de pagamento do B2B, por negociação do ERP: prazo, desconto
 * máximo e valor máximo do pedido. Substituem os campos AD_* da Social
 * (AD_VLRMAXVENDA e afins); sem cadastro, vale a taxa da negociação no ERP e
 * não há teto.
 */
export default function CondicoesPagamentoPage() {
  const [busca, setBusca] = useState('');
  const negociacoes = useQuery({ queryKey: ['negociacoes-erp'], queryFn: listNegociacoes });
  const condicoes = useQuery({ queryKey: ['condicoes-pagamento'], queryFn: listCondicoesPagamento });

  const linhas = useMemo<Linha[]>(() => {
    const porCodigo = new Map((condicoes.data ?? []).map((c) => [c.codtipvenda, c]));
    const lista: Linha[] = (negociacoes.data ?? []).map((n) => {
      const c = porCodigo.get(n.codtipvenda) ?? null;
      return {
        codtipvenda: n.codtipvenda,
        descricao: n.descricao,
        descontoErp: c?.taxa_erp ?? (c ? null : n.desconto_maximo),
        ativaNoErp: true,
        condicao: c,
      };
    });
    const vistas = new Set(lista.map((l) => l.codtipvenda));
    // Cadastradas que não vieram do ERP (inativas, ou a lista do ERP falhou).
    for (const c of condicoes.data ?? []) {
      if (vistas.has(c.codtipvenda)) continue;
      lista.push({
        codtipvenda: c.codtipvenda,
        descricao: c.descricao ?? `Negociação ${c.codtipvenda}`,
        descontoErp: c.taxa_erp,
        ativaNoErp: c.ativa_no_erp,
        condicao: c,
      });
    }
    const termo = busca.trim().toUpperCase();
    return lista
      .filter((l) => !termo || `${l.codtipvenda} ${l.descricao}`.toUpperCase().includes(termo))
      .sort((a, b) => a.codtipvenda - b.codtipvenda);
  }, [negociacoes.data, condicoes.data, busca]);

  const carregando = negociacoes.isLoading || condicoes.isLoading;
  const cadastradas = condicoes.data?.length ?? 0;

  return (
    <div className="page">
      <header className="page-header">
        <h1>Condições de pagamento</h1>
        <p className="muted">
          Prazo, desconto máximo e valor máximo do pedido por negociação do ERP. Substituem o
          AD_VLRMAXVENDA. Sem cadastro, vale a taxa da negociação no ERP como desconto máximo e o
          pedido não tem teto.
        </p>
      </header>

      <div className="toolbar card">
        <label>
          Buscar
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Código ou descrição"
          />
        </label>
        <p className="muted" style={{ margin: 0 }}>
          {negociacoes.data ? `${negociacoes.data.length} negociações ativas no ERP · ` : ''}
          {cadastradas} com condição cadastrada
        </p>
      </div>

      {carregando ? <p className="muted">Carregando…</p> : null}
      {negociacoes.error ? (
        <p className="error">
          Não foi possível carregar as negociações do ERP:{' '}
          {apiErrorMessage(negociacoes.error, 'erro inesperado')}. Abaixo, só as já cadastradas.
        </p>
      ) : null}
      {condicoes.error ? (
        <p className="error">
          Não foi possível carregar as condições cadastradas:{' '}
          {apiErrorMessage(condicoes.error, 'erro inesperado')}
        </p>
      ) : null}

      {!carregando ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Negociação</th>
                <th>Prazo</th>
                <th>Desconto máx. (%)</th>
                <th>Valor máx. do pedido (R$)</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <LinhaCondicao key={l.codtipvenda} linha={l} />
              ))}
              {linhas.length === 0 ? (
                <tr>
                  <td colSpan={7} className="muted">
                    Nenhuma negociação encontrada.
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

function LinhaCondicao({ linha }: { linha: Linha }) {
  const qc = useQueryClient();
  const c = linha.condicao;
  const inicial = useMemo(
    () => ({
      prazo: c?.prazo ?? '',
      desconto: c?.desconto_maximo != null ? String(c.desconto_maximo) : '',
      valor: c?.valor_maximo != null ? String(c.valor_maximo) : '',
    }),
    [c],
  );
  const [form, setForm] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);

  useEffect(() => setForm(inicial), [inicial]);

  const desconto = numero(form.desconto);
  const valor = numero(form.valor);
  const invalido =
    (desconto !== null && (Number.isNaN(desconto) || desconto < 0 || desconto > 100)) ||
    (valor !== null && (Number.isNaN(valor) || valor < 0.01));
  const mudou =
    form.prazo !== inicial.prazo || form.desconto !== inicial.desconto || form.valor !== inicial.valor;

  const atualizar = () => qc.invalidateQueries({ queryKey: ['condicoes-pagamento'] });

  const salvar = useMutation({
    mutationFn: () =>
      salvarCondicaoPagamento(linha.codtipvenda, {
        prazo: form.prazo.trim() || null,
        desconto_maximo: desconto,
        valor_maximo: valor,
      }),
    onMutate: () => {
      setErro(null);
      setSalvo(false);
    },
    onSuccess: () => {
      setSalvo(true);
      atualizar();
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível salvar')),
  });

  const remover = useMutation({
    mutationFn: () => removerCondicaoPagamento(linha.codtipvenda),
    onMutate: () => {
      setErro(null);
      setSalvo(false);
    },
    onSuccess: atualizar,
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível remover')),
  });

  const ocupado = salvar.isPending || remover.isPending;
  const mudar = (campo: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [campo]: e.target.value }));
    setSalvo(false);
  };
  const rotulo = `${linha.codtipvenda} ${linha.descricao}`;

  return (
    <tr>
      <td>{linha.codtipvenda}</td>
      <td>
        {linha.descricao}
        {!linha.ativaNoErp ? (
          <>
            {' '}
            <span className="badge" title="A negociação não está ativa no ERP">
              inativa no ERP
            </span>
          </>
        ) : null}
      </td>
      <td>
        <input
          aria-label={`Prazo de ${rotulo}`}
          value={form.prazo}
          maxLength={60}
          placeholder="Ex.: 30/60/90"
          onChange={mudar('prazo')}
        />
      </td>
      <td>
        <input
          aria-label={`Desconto máximo de ${rotulo}`}
          type="number"
          min={0}
          max={100}
          step={0.01}
          value={form.desconto}
          placeholder={linha.descontoErp != null ? `ERP: ${linha.descontoErp}` : ''}
          onChange={mudar('desconto')}
          style={{ maxWidth: 120 }}
        />
      </td>
      <td>
        <input
          aria-label={`Valor máximo de ${rotulo}`}
          type="number"
          min={0.01}
          step={0.01}
          value={form.valor}
          placeholder="Sem teto"
          onChange={mudar('valor')}
          style={{ maxWidth: 160 }}
        />
      </td>
      <td>
        {c ? (
          <span className="status-ok" title={c.valor_maximo ? `Teto ${moeda(c.valor_maximo)}` : undefined}>
            Cadastrada
          </span>
        ) : (
          <span className="muted">Padrão do ERP</span>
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
        <div className="row" style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={ocupado || invalido || !mudou || !linha.ativaNoErp}
            title={invalido ? 'Desconto de 0 a 100 e valor máximo a partir de R$ 0,01' : undefined}
            onClick={() => salvar.mutate()}
            aria-label={`Salvar ${rotulo}`}
          >
            Salvar
          </button>
          {c ? (
            <button
              type="button"
              className="btn"
              disabled={ocupado}
              onClick={() => {
                if (window.confirm(`Remover a condição de ${linha.descricao}? Volta ao padrão do ERP.`)) {
                  remover.mutate();
                }
              }}
              aria-label={`Remover ${rotulo}`}
            >
              Remover
            </button>
          ) : null}
        </div>
      </td>
    </tr>
  );
}
