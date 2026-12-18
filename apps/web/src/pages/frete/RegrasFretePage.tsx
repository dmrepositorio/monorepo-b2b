import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  alterarRegraFrete,
  apiErrorMessage,
  buscarCep,
  buscarTransportadoras,
  criarRegraFrete,
  listRegrasFrete,
  removerRegraFrete,
  type EnderecoCep,
  type RegraFrete,
  type SalvarRegraFrete,
  type TipoFrete,
} from '../../lib/api';

const TIPOS_FRETE: { valor: TipoFrete; label: string; ajuda: string }[] = [
  { valor: 'C', label: 'CIF', ajuda: 'a empresa paga o frete' },
  { valor: 'F', label: 'FOB', ajuda: 'o cliente paga o frete' },
  { valor: 'S', label: 'Sem frete', ajuda: 'não há frete' },
  { valor: 'R', label: 'Retira', ajuda: 'o cliente retira' },
];
const ROTULO_TIPO = Object.fromEntries(TIPOS_FRETE.map((t) => [t.valor, t.label])) as Record<
  TipoFrete,
  string
>;

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function faixa(r: RegraFrete) {
  if (!r.valor_min && r.valor_max == null) return 'Qualquer total';
  if (r.valor_max == null) return `A partir de ${moeda(r.valor_min)}`;
  return `${moeda(r.valor_min)} a ${moeda(r.valor_max)}`;
}

/**
 * Regras de frete do B2B: que transportadora atende cada UF ou cidade, em que
 * faixa do total, quem paga e quanto. Substituem a view FRETE_SOCIAL da
 * Social. Sem regra, a loja e o app não têm opção de entrega.
 */
export default function RegrasFretePage() {
  const qc = useQueryClient();
  const regras = useQuery({ queryKey: ['regras-frete'], queryFn: listRegrasFrete });
  const [editando, setEditando] = useState<RegraFrete | 'nova' | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const remover = useMutation({
    mutationFn: (id: number) => removerRegraFrete(id),
    onMutate: () => {
      setErro(null);
      setAviso(null);
    },
    onSuccess: () => {
      setAviso('Regra removida.');
      qc.invalidateQueries({ queryKey: ['regras-frete'] });
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível remover a regra')),
  });

  const ativas = (regras.data ?? []).filter((r) => r.ativo).length;

  return (
    <div className="page">
      <header className="page-header row">
        <div>
          <h1>Regras de frete</h1>
          <p className="muted">
            Que transportadora atende cada UF ou cidade, em que faixa do total do pedido, quem paga e
            quanto. Para a mesma transportadora vale a regra mais específica (cidade, depois UF,
            depois geral) e, empatando, a de menor prioridade.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setAviso(null);
            setEditando('nova');
          }}
        >
          Nova regra
        </button>
      </header>

      {regras.data && ativas === 0 ? (
        <div className="aviso-cota aviso-cota-estourou" role="alert">
          <strong>Nenhuma regra de frete ativa.</strong> Sem regras, a loja e o app ficam sem opção
          de frete: o cliente não consegue escolher a entrega do pedido. Cadastre ao menos uma regra
          geral (sem UF e sem cidade).
        </div>
      ) : null}

      {erro ? <p className="error">{erro}</p> : null}
      {aviso ? <p className="status-ok">{aviso}</p> : null}
      {regras.isLoading ? <p className="muted">Carregando…</p> : null}
      {regras.error ? (
        <p className="error">
          Não foi possível carregar as regras de frete:{' '}
          {apiErrorMessage(regras.error, 'erro inesperado')}
        </p>
      ) : null}

      {regras.data ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Transportadora</th>
                <th>UF</th>
                <th>Cidade</th>
                <th>Faixa do total</th>
                <th>Tipo</th>
                <th>Frete</th>
                <th>Prioridade</th>
                <th>Padrão</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {regras.data.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.transportadora ?? (
                      <span className="status-blocked" title="Inativa ou não é mais transportadora no ERP">
                        Parceiro {r.codparctransp} (fora do ERP)
                      </span>
                    )}
                    {r.descricao ? <div className="muted">{r.descricao}</div> : null}
                  </td>
                  <td>{r.coduf ?? 'Todas'}</td>
                  <td>{r.codcid ?? 'Todas'}</td>
                  <td>{faixa(r)}</td>
                  <td>
                    {ROTULO_TIPO[r.cif_fob] ?? r.cif_fob}
                    {r.tipo ? <div className="muted">{r.tipo}</div> : null}
                  </td>
                  <td>{r.cif_fob === 'F' ? moeda(r.vlrfrete) : '—'}</td>
                  <td>{r.prioridade}</td>
                  <td>{r.padrao ? 'Sim' : '—'}</td>
                  <td>
                    <span className={r.ativo ? 'status-ok' : 'muted'}>
                      {r.ativo ? 'Ativa' : 'Inativa'}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setAviso(null);
                          setEditando(r);
                        }}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={remover.isPending}
                        onClick={() => {
                          if (window.confirm('Remover esta regra de frete?')) remover.mutate(r.id);
                        }}
                      >
                        Remover
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {regras.data.length === 0 ? (
                <tr>
                  <td colSpan={10} className="muted">
                    Nenhuma regra cadastrada.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}

      {editando ? (
        <RegraModal
          regra={editando === 'nova' ? null : editando}
          aoFechar={() => setEditando(null)}
          aoSalvar={() => {
            setEditando(null);
            setAviso(editando === 'nova' ? 'Regra criada.' : 'Regra salva.');
            qc.invalidateQueries({ queryKey: ['regras-frete'] });
          }}
        />
      ) : null}
    </div>
  );
}

/** Campo vazio = null; texto que não é número = NaN. */
function numero(texto: string): number | null {
  const t = texto.trim();
  if (!t) return null;
  return Number(t.replace(',', '.'));
}

const texto = (v: number | null | undefined) => (v == null ? '' : String(v));

function RegraModal({
  regra,
  aoFechar,
  aoSalvar,
}: {
  regra: RegraFrete | null;
  aoFechar: () => void;
  aoSalvar: () => void;
}) {
  const [transp, setTransp] = useState<{ codparc: number; nome: string } | null>(
    regra ? { codparc: regra.codparctransp, nome: regra.transportadora ?? `Parceiro ${regra.codparctransp}` } : null,
  );
  const [busca, setBusca] = useState('');
  const [form, setForm] = useState({
    coduf: texto(regra?.coduf),
    codcid: texto(regra?.codcid),
    valor_min: regra && regra.valor_min ? String(regra.valor_min) : '',
    valor_max: texto(regra?.valor_max),
    cif_fob: (regra?.cif_fob ?? 'F') as TipoFrete,
    vlrfrete: regra ? String(regra.vlrfrete) : '',
    tipo: regra?.tipo ?? '',
    descricao: regra?.descricao ?? '',
    prioridade: regra ? String(regra.prioridade) : '0',
    padrao: regra?.padrao ?? false,
    ativo: regra?.ativo ?? true,
  });
  const [cep, setCep] = useState('');
  const [endereco, setEndereco] = useState<EnderecoCep | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [aoFechar]);

  const termo = busca.trim();
  const transportadoras = useQuery({
    queryKey: ['transportadoras', termo],
    queryFn: () => buscarTransportadoras(termo, 15),
    enabled: termo.length >= 2,
  });

  const consultarCep = useMutation({
    mutationFn: () => buscarCep(cep),
    onMutate: () => {
      setErro(null);
      setEndereco(null);
    },
    onSuccess: (e) => {
      setEndereco(e);
      if (e.codcid) setForm((f) => ({ ...f, codcid: String(e.codcid) }));
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível consultar o CEP')),
  });

  const salvar = useMutation({
    mutationFn: (dados: SalvarRegraFrete) =>
      regra ? alterarRegraFrete(regra.id, dados) : criarRegraFrete(dados),
    onMutate: () => setErro(null),
    onSuccess: aoSalvar,
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível salvar a regra')),
  });

  const mudar = (campo: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [campo]: e.target.value }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!transp) {
      setErro('Escolha a transportadora.');
      return;
    }
    const dados: SalvarRegraFrete = {
      codparctransp: transp.codparc,
      coduf: numero(form.coduf),
      codcid: numero(form.codcid),
      valor_min: numero(form.valor_min),
      valor_max: numero(form.valor_max),
      cif_fob: form.cif_fob,
      vlrfrete: form.cif_fob === 'F' ? numero(form.vlrfrete) : 0,
      tipo: form.tipo.trim() || null,
      descricao: form.descricao.trim() || null,
      prioridade: numero(form.prioridade),
      padrao: form.padrao,
      ativo: form.ativo,
    };
    const numeros = [dados.coduf, dados.codcid, dados.valor_min, dados.valor_max, dados.vlrfrete, dados.prioridade];
    if (numeros.some((n) => n !== null && Number.isNaN(n))) {
      setErro('Confira os campos numéricos.');
      return;
    }
    if (dados.codcid != null && dados.coduf == null) {
      setErro('Informe a UF da cidade.');
      return;
    }
    salvar.mutate(dados);
  }

  return (
    <div className="modal-fundo" onClick={aoFechar}>
      <form
        className="modal-caixa"
        role="dialog"
        aria-modal="true"
        aria-labelledby="regra-titulo"
        onClick={(e) => e.stopPropagation()}
        onSubmit={onSubmit}
        style={{ maxWidth: 720, width: '100%', maxHeight: '90vh', overflow: 'auto' }}
      >
        <h2 id="regra-titulo">{regra ? 'Editar regra de frete' : 'Nova regra de frete'}</h2>

        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          {transp ? (
            <div className="form-grid">
              <div>
                <span className="muted">Transportadora</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  <strong>
                    {transp.nome} ({transp.codparc})
                  </strong>
                  <button type="button" className="btn" onClick={() => setTransp(null)}>
                    Trocar
                  </button>
                </span>
              </div>
            </div>
          ) : (
            <div className="form-grid">
              <label>
                Transportadora
                <input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Nome, razão social ou CNPJ (2 letras ou mais)"
                  autoFocus
                />
              </label>
            </div>
          )}
          {!transp && termo.length >= 2 ? (
            <div style={{ margin: '6px 0 12px' }}>
              {transportadoras.isLoading ? <p className="muted">Buscando…</p> : null}
              {transportadoras.error ? (
                <p className="error">
                  {apiErrorMessage(transportadoras.error, 'Não foi possível buscar as transportadoras')}
                </p>
              ) : null}
              {transportadoras.data?.length === 0 ? (
                <p className="muted">Nenhuma transportadora ativa encontrada.</p>
              ) : null}
              <ul className="link-list" style={{ listStyle: 'none', paddingLeft: 0 }}>
                {(transportadoras.data ?? []).map((t) => (
                  <li key={t.codparc}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ color: 'inherit', width: '100%', justifyContent: 'flex-start' }}
                      onClick={() => {
                        setTransp({ codparc: t.codparc, nome: t.nomeparc });
                        setBusca('');
                      }}
                    >
                      {t.nomeparc} ({t.codparc})
                      {t.cgc_cpf ? <span className="muted"> · {t.cgc_cpf}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </fieldset>

        <div className="form-grid">
          <label>
            UF (CODUF)
            <input type="number" min={1} step={1} value={form.coduf} onChange={mudar('coduf')} placeholder="Todas" />
            <small className="muted">Código da UF no ERP. Vazio vale para todas.</small>
          </label>
          <label>
            Cidade (CODCID)
            <input type="number" min={1} step={1} value={form.codcid} onChange={mudar('codcid')} placeholder="Todas" />
            <small className="muted">Vazio vale para a UF inteira.</small>
          </label>
          <label>
            Achar a cidade pelo CEP
            <span style={{ display: 'flex', gap: 6 }}>
              <input
                value={cep}
                onChange={(e) => setCep(e.target.value)}
                placeholder="00000-000"
                inputMode="numeric"
              />
              <button
                type="button"
                className="btn"
                disabled={consultarCep.isPending || cep.replace(/\D/g, '').length !== 8}
                onClick={() => consultarCep.mutate()}
              >
                Buscar
              </button>
            </span>
            {endereco ? (
              <small className={endereco.codcid ? 'status-ok' : 'error'}>
                {endereco.codcid
                  ? `${endereco.cidade ?? ''} – ${endereco.uf ?? ''}: cidade ${endereco.codcid}. Confira a UF.`
                  : `${endereco.cidade ?? 'Cidade'} – ${endereco.uf ?? ''} não está no cadastro do ERP.`}
              </small>
            ) : null}
          </label>
        </div>

        <div className="form-grid" style={{ marginTop: 12 }}>
          <label>
            Total a partir de (R$)
            <input type="number" min={0} step={0.01} value={form.valor_min} onChange={mudar('valor_min')} placeholder="0,00" />
          </label>
          <label>
            Total até (R$)
            <input type="number" min={0} step={0.01} value={form.valor_max} onChange={mudar('valor_max')} placeholder="Sem limite" />
          </label>
          <label>
            Tipo de frete
            <select
              value={form.cif_fob}
              onChange={(e) => setForm((f) => ({ ...f, cif_fob: e.target.value as TipoFrete }))}
            >
              {TIPOS_FRETE.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.label} ({t.ajuda})
                </option>
              ))}
            </select>
          </label>
          <label>
            Valor do frete (R$)
            <input
              type="number"
              min={0}
              step={0.01}
              value={form.cif_fob === 'F' ? form.vlrfrete : ''}
              disabled={form.cif_fob !== 'F'}
              onChange={mudar('vlrfrete')}
              placeholder={form.cif_fob === 'F' ? '0,00' : 'Só no FOB'}
            />
          </label>
          <label>
            Prioridade
            <input type="number" min={-1000} max={1000} step={1} value={form.prioridade} onChange={mudar('prioridade')} />
            <small className="muted">Menor vem primeiro.</small>
          </label>
          <label>
            Modalidade
            <input value={form.tipo} maxLength={20} onChange={mudar('tipo')} placeholder="Ex.: Rodoviário" />
          </label>
          <label style={{ gridColumn: '1 / -1' }}>
            Descrição para o cliente
            <input value={form.descricao} maxLength={120} onChange={mudar('descricao')} placeholder="Ex.: Entrega em até 3 dias úteis" />
          </label>
        </div>

        <div style={{ display: 'flex', gap: 16, margin: '12px 0' }}>
          <label className="inline-check">
            <input
              type="checkbox"
              checked={form.padrao}
              onChange={(e) => setForm((f) => ({ ...f, padrao: e.target.checked }))}
            />
            Padrão (já vem escolhida)
          </label>
          <label className="inline-check">
            <input
              type="checkbox"
              checked={form.ativo}
              onChange={(e) => setForm((f) => ({ ...f, ativo: e.target.checked }))}
            />
            Ativa
          </label>
        </div>

        {erro ? (
          <p className="error" role="alert">
            {erro}
          </p>
        ) : null}
        <div className="row" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={aoFechar}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={salvar.isPending}>
            {salvar.isPending ? 'Salvando…' : 'Salvar regra'}
          </button>
        </div>
      </form>
    </div>
  );
}
