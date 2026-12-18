import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  alterarRegraFreteB2b,
  apiErrorMessage,
  buscarCep,
  buscarTransportadoras,
  criarRegraFreteB2b,
  getConfigFrete,
  listRegrasFreteB2b,
  removerRegraFreteB2b,
  salvarConfigFrete,
  simularFrete,
  type ConfigFrete,
  type EnderecoCep,
  type OpcaoFrete,
  type RegraFreteB2b,
  type SalvarRegraFreteB2b,
  type SimulacaoFrete,
} from '../../lib/api';
import FreteSankhyaPage from './FreteSankhyaPage';

type Aba = 'config' | 'regras' | 'simulador' | 'sankhya';

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
const cepFmt = (c: string | null) => (c ? `${c.slice(0, 5)}-${c.slice(5)}` : '');

const ORIGEM: Record<OpcaoFrete['origem'], string> = {
  sankhya: 'Tabela do Sankhya',
  sankhya_erp: 'Simulador do Sankhya',
  proprio: 'Frete próprio',
};

/**
 * Painel » Frete: de onde vem o frete do app e da loja (Sankhya, simulador do
 * Sankhya ou frete próprio do B2B), o cadastro do frete próprio por
 * transportadora, um simulador e as tabelas do Sankhya (só leitura).
 */
export default function FretePage() {
  const [aba, setAba] = useState<Aba>('config');
  const abas: { id: Aba; nome: string }[] = [
    { id: 'config', nome: 'Como calcular' },
    { id: 'regras', nome: 'Frete próprio' },
    { id: 'simulador', nome: 'Simulador' },
    { id: 'sankhya', nome: 'Tabelas do Sankhya' },
  ];
  return (
    <div className="page">
      <header className="page-header">
        <h1>Frete</h1>
        <p className="muted">
          O frete vem primeiro do Sankhya (tabelas para cálculo de frete). Quando o Sankhya não tem
          rota para o cliente, entra o frete próprio do B2B, cadastrado aqui por transportadora.
        </p>
      </header>
      <div className="admin-layout">
        <nav className="tabs" aria-label="Seções do frete">
          {abas.map((a) => (
            <button
              key={a.id}
              type="button"
              className={aba === a.id ? 'tab active' : 'tab'}
              aria-current={aba === a.id ? 'page' : undefined}
              onClick={() => setAba(a.id)}
            >
              {a.nome}
            </button>
          ))}
        </nav>
        <div className="admin-content">
          {aba === 'config' ? <CartaoConfig /> : null}
          {aba === 'regras' ? <RegrasProprias /> : null}
          {aba === 'simulador' ? <Simulador /> : null}
          {aba === 'sankhya' ? <FreteSankhyaPage embutida /> : null}
        </div>
      </div>
    </div>
  );
}

/* ── Como calcular ─────────────────────────────────────────────────── */

function CartaoConfig() {
  const qc = useQueryClient();
  const atual = useQuery({ queryKey: ['frete-config'], queryFn: getConfigFrete });
  const [form, setForm] = useState<ConfigFrete | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => {
    if (atual.data) setForm(atual.data);
  }, [atual.data]);

  const salvar = useMutation({
    mutationFn: (c: ConfigFrete) => salvarConfigFrete(c),
    onMutate: () => setAviso(null),
    onSuccess: (c) => {
      qc.setQueryData(['frete-config'], c);
      setAviso('Configuração salva. Vale em até 1 minuto.');
    },
  });

  if (atual.isLoading || !form) {
    return atual.error ? (
      <p className="error">{apiErrorMessage(atual.error, 'Não foi possível ler a configuração do frete')}</p>
    ) : (
      <p className="muted">Carregando…</p>
    );
  }
  const muda = <K extends keyof ConfigFrete>(k: K, v: ConfigFrete[K]) => setForm({ ...form, [k]: v });

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        salvar.mutate(form);
      }}
    >
      <h2>Como o frete é calculado</h2>
      <ol className="muted" style={{ marginTop: 0 }}>
        <li>Simulador do Sankhya, se ligado e o pedido já estiver no ERP.</li>
        <li>Tabelas para cálculo de frete do Sankhya, calculadas no B2B.</li>
        <li>Frete próprio do B2B, conforme a opção abaixo.</li>
      </ol>

      <fieldset>
        <legend>Sankhya</legend>
        <label className="inline-check">
          <input type="checkbox" checked={form.sankhya} onChange={(e) => muda('sankhya', e.target.checked)} />
          Usar as tabelas para cálculo de frete do Sankhya
        </label>
        <div style={{ margin: '8px 0 0 24px' }}>
          <span className="muted">Rota sem fórmula:</span>
          <label className="inline-check">
            <input
              type="radio"
              name="semFormula"
              checked={form.rotaSemFormula === 'percentual'}
              onChange={() => muda('rotaSemFormula', 'percentual')}
              disabled={!form.sankhya}
            />
            Valor + Percentual da nota, nunca abaixo do mínimo (recomendado)
          </label>
          <label className="inline-check">
            <input
              type="radio"
              name="semFormula"
              checked={form.rotaSemFormula === 'valor'}
              onChange={() => muda('rotaSemFormula', 'valor')}
              disabled={!form.sankhya}
            />
            Só o campo Valor, exatamente como o ERP
          </label>
          <small className="muted" style={{ display: 'block' }}>
            O ERP usa só o campo Valor quando a rota não tem fórmula. Se ele estiver vazio, a
            transportadora não aparece.
          </small>
        </div>
        <label className="inline-check" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={form.simulacaoErp}
            onChange={(e) => muda('simulacaoErp', e.target.checked)}
          />
          Pedir o frete ao simulador do Sankhya quando o pedido já estiver no ERP
        </label>
        <small className="muted" style={{ display: 'block', marginLeft: 24 }}>
          Usa o serviço de simulação de frete do próprio Sankhya, pela API Gateway (não grava nada).
          Só funciona com o número do pedido (NUNOTA); se o ERP der erro ou não trouxer tabela, vale
          o cálculo pelas tabelas.
        </small>
      </fieldset>

      <fieldset style={{ marginTop: 12 }}>
        <legend>Frete próprio do B2B</legend>
        {(
          [
            ['reserva', 'Só quando o Sankhya não tiver opção para o cliente (recomendado)'],
            ['sempre', 'Sempre, junto com o Sankhya, para as transportadoras que ele não trouxer'],
            ['desligado', 'Nunca'],
          ] as const
        ).map(([v, t]) => (
          <label key={v} className="inline-check" style={{ display: 'block' }}>
            <input type="radio" name="proprio" checked={form.proprio === v} onChange={() => muda('proprio', v)} />
            {t}
          </label>
        ))}
      </fieldset>

      {salvar.error ? (
        <p className="error" role="alert">
          {apiErrorMessage(salvar.error, 'Não foi possível salvar')}
        </p>
      ) : null}
      {aviso ? <p className="status-ok">{aviso}</p> : null}
      <button type="submit" className="btn btn-primary" disabled={salvar.isPending}>
        {salvar.isPending ? 'Salvando…' : 'Salvar'}
      </button>
    </form>
  );
}

/* ── Frete próprio ─────────────────────────────────────────────────── */

function destinoTexto(r: RegraFreteB2b) {
  if (r.codcid != null) return `Cidade ${r.codcid} (UF ${r.coduf})`;
  if (r.cep_ini) return `CEP ${cepFmt(r.cep_ini)} a ${cepFmt(r.cep_fim)}`;
  if (r.coduf != null) return `UF ${r.coduf}`;
  return 'Qualquer destino';
}

function faixaTexto(min: number, max: number | null, un: (v: number) => string) {
  if (!min && max == null) return 'qualquer';
  if (max == null) return `a partir de ${un(min)}`;
  return `${un(min)} a ${un(max)}`;
}

export function precoTexto(r: Pick<RegraFreteB2b, 'valor_fixo' | 'percentual' | 'valor_kg' | 'pedagio_100kg'>) {
  const p = [
    r.valor_fixo ? moeda(r.valor_fixo) : null,
    r.percentual ? `${num(r.percentual)}% da nota` : null,
    r.valor_kg ? `${moeda(r.valor_kg)}/kg` : null,
    r.pedagio_100kg ? `pedágio ${moeda(r.pedagio_100kg)}/100 kg` : null,
  ].filter(Boolean);
  return p.length ? p.join(' + ') : 'R$ 0,00';
}

function RegrasProprias() {
  const qc = useQueryClient();
  const regras = useQuery({ queryKey: ['frete-regras'], queryFn: listRegrasFreteB2b });
  const [editando, setEditando] = useState<RegraFreteB2b | 'nova' | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const remover = useMutation({
    mutationFn: (id: number) => removerRegraFreteB2b(id),
    onMutate: () => setAviso(null),
    onSuccess: () => {
      setAviso('Regra removida.');
      qc.invalidateQueries({ queryKey: ['frete-regras'] });
    },
  });
  const ativas = (regras.data ?? []).filter((r) => r.ativo).length;

  return (
    <section className="card">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <h2>Frete próprio</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Preço por transportadora e destino:{' '}
            <strong>fixo + % da nota + R$/kg + pedágio por 100 kg</strong>, nunca abaixo do mínimo,
            e grátis (CIF) a partir de um total. Use várias regras com faixas de peso para montar a
            tabela de frete-peso da transportadora. Vale a regra de destino mais específico
            (cidade, faixa de CEP, UF, qualquer) e, empatando, a de menor prioridade.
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
      </div>

      {regras.data && ativas === 0 ? (
        <div className="aviso-cota" role="note">
          Nenhuma regra ativa: quando o Sankhya não tiver rota para o cliente, ele fica sem opção de
          entrega. Cadastre ao menos uma regra para a UF.
        </div>
      ) : null}
      {remover.error ? <p className="error">{apiErrorMessage(remover.error, 'Não foi possível remover')}</p> : null}
      {aviso ? <p className="status-ok">{aviso}</p> : null}
      {regras.isLoading ? <p className="muted">Carregando…</p> : null}
      {regras.error ? (
        <p className="error">{apiErrorMessage(regras.error, 'Não foi possível carregar as regras')}</p>
      ) : null}

      {regras.data ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Transportadora</th>
                <th>Destino</th>
                <th>Total</th>
                <th>Peso</th>
                <th>Preço</th>
                <th>Mínimo</th>
                <th>Grátis acima de</th>
                <th>Prazo</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {regras.data.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.transportadora ?? (
                      <span className="status-blocked">Parceiro {r.codparctransp} (fora do ERP)</span>
                    )}
                    {r.descricao ? <div className="muted">{r.descricao}</div> : null}
                  </td>
                  <td>{destinoTexto(r)}</td>
                  <td>{faixaTexto(r.valor_min, r.valor_max, moeda)}</td>
                  <td>{faixaTexto(r.peso_min, r.peso_max, (v) => `${num(v)} kg`)}</td>
                  <td>{precoTexto(r)}</td>
                  <td>{r.minimo ? moeda(r.minimo) : '—'}</td>
                  <td>{r.gratis_acima != null ? moeda(r.gratis_acima) : '—'}</td>
                  <td>{r.prazo_dias != null ? `${r.prazo_dias} d.u.` : '—'}</td>
                  <td>
                    {r.ativo ? 'Ativa' : <span className="muted">Inativa</span>}
                    {r.padrao ? <div className="muted">Padrão</div> : null}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button type="button" className="btn" onClick={() => setEditando(r)}>
                      Editar
                    </button>{' '}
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
            setAviso(editando === 'nova' ? 'Regra criada.' : 'Regra salva.');
            setEditando(null);
            qc.invalidateQueries({ queryKey: ['frete-regras'] });
          }}
        />
      ) : null}
    </section>
  );
}

/** Campo vazio = null; texto que não é número = NaN. */
function numero(texto: string): number | null {
  const t = texto.trim();
  if (!t) return null;
  return Number(t.replace(',', '.'));
}
const texto = (v: number | null | undefined) => (v == null ? '' : String(v));
const textoNaoZero = (v: number | null | undefined) => (v ? String(v) : '');

function RegraModal({
  regra,
  aoFechar,
  aoSalvar,
}: {
  regra: RegraFreteB2b | null;
  aoFechar: () => void;
  aoSalvar: () => void;
}) {
  const [transp, setTransp] = useState<{ codparc: number; nome: string } | null>(
    regra ? { codparc: regra.codparctransp, nome: regra.transportadora ?? `Parceiro ${regra.codparctransp}` } : null,
  );
  const [busca, setBusca] = useState('');
  const [form, setForm] = useState({
    descricao: regra?.descricao ?? '',
    modalidade: regra?.modalidade ?? '',
    coduf: texto(regra?.coduf),
    codcid: texto(regra?.codcid),
    cep_ini: cepFmt(regra?.cep_ini ?? null),
    cep_fim: cepFmt(regra?.cep_fim ?? null),
    valor_min: textoNaoZero(regra?.valor_min),
    valor_max: texto(regra?.valor_max),
    peso_min: textoNaoZero(regra?.peso_min),
    peso_max: texto(regra?.peso_max),
    valor_fixo: textoNaoZero(regra?.valor_fixo),
    percentual: textoNaoZero(regra?.percentual),
    valor_kg: textoNaoZero(regra?.valor_kg),
    pedagio_100kg: textoNaoZero(regra?.pedagio_100kg),
    minimo: textoNaoZero(regra?.minimo),
    gratis_acima: texto(regra?.gratis_acima),
    prazo_dias: texto(regra?.prazo_dias),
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
    mutationFn: (dados: SalvarRegraFreteB2b) => (regra ? alterarRegraFreteB2b(regra.id, dados) : criarRegraFreteB2b(dados)),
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
    const n = (k: keyof typeof form) => numero(String(form[k]));
    const dados: SalvarRegraFreteB2b = {
      codparctransp: transp.codparc,
      descricao: form.descricao.trim() || null,
      modalidade: form.modalidade.trim() || null,
      coduf: n('coduf'),
      codcid: n('codcid'),
      cep_ini: form.cep_ini.trim() || null,
      cep_fim: form.cep_fim.trim() || null,
      valor_min: n('valor_min') ?? 0,
      valor_max: n('valor_max'),
      peso_min: n('peso_min') ?? 0,
      peso_max: n('peso_max'),
      valor_fixo: n('valor_fixo') ?? 0,
      percentual: n('percentual') ?? 0,
      valor_kg: n('valor_kg') ?? 0,
      pedagio_100kg: n('pedagio_100kg') ?? 0,
      minimo: n('minimo') ?? 0,
      gratis_acima: n('gratis_acima'),
      prazo_dias: n('prazo_dias'),
      prioridade: n('prioridade') ?? 0,
      padrao: form.padrao,
      ativo: form.ativo,
    };
    const numeros = Object.values(dados).filter((v) => typeof v === 'number') as number[];
    if (numeros.some((v) => Number.isNaN(v))) {
      setErro('Confira os campos numéricos.');
      return;
    }
    if (dados.codcid != null && dados.coduf == null) {
      setErro('Informe a UF da cidade.');
      return;
    }
    if (Boolean(dados.cep_ini) !== Boolean(dados.cep_fim)) {
      setErro('Informe o CEP inicial e o final da faixa.');
      return;
    }
    salvar.mutate(dados);
  }

  const campoNum = (campo: keyof typeof form, rotulo: string, ajuda?: string, ph = '0') => (
    <label>
      {rotulo}
      <input inputMode="decimal" value={String(form[campo])} onChange={mudar(campo)} placeholder={ph} />
      {ajuda ? <small className="muted">{ajuda}</small> : null}
    </label>
  );

  return (
    <div className="modal-fundo" onClick={aoFechar}>
      <form
        className="modal-caixa"
        role="dialog"
        aria-modal="true"
        aria-labelledby="regra-titulo"
        onClick={(e) => e.stopPropagation()}
        onSubmit={onSubmit}
        style={{ maxWidth: 820, width: '100%', maxHeight: '90vh', overflow: 'auto' }}
      >
        <h2 id="regra-titulo">{regra ? 'Editar regra de frete' : 'Nova regra de frete'}</h2>

        <h3>Transportadora</h3>
        {transp ? (
          <p style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <strong>
              {transp.nome} ({transp.codparc})
            </strong>
            <button type="button" className="btn" onClick={() => setTransp(null)}>
              Trocar
            </button>
          </p>
        ) : (
          <>
            <label>
              Buscar transportadora do ERP
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Nome, razão social ou CNPJ (2 letras ou mais)"
                autoFocus
              />
            </label>
            {termo.length >= 2 ? (
              <div style={{ margin: '6px 0 12px' }}>
                {transportadoras.isLoading ? <p className="muted">Buscando…</p> : null}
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
          </>
        )}
        <div className="form-grid">
          <label>
            Modalidade
            <input value={form.modalidade} maxLength={30} onChange={mudar('modalidade')} placeholder="Ex.: Rodoviário" />
          </label>
          <label>
            Descrição para o cliente
            <input value={form.descricao} maxLength={120} onChange={mudar('descricao')} placeholder="Ex.: Entrega em até 3 dias úteis" />
          </label>
        </div>

        <h3>Destino</h3>
        <div className="form-grid">
          {campoNum('coduf', 'UF (CODUF)', 'Código da UF no ERP. Vazio vale para todas.', 'Todas')}
          {campoNum('codcid', 'Cidade (CODCID)', 'Vazio vale para a UF inteira.', 'Todas')}
          <label>
            Achar a cidade pelo CEP
            <span style={{ display: 'flex', gap: 6 }}>
              <input value={cep} onChange={(e) => setCep(e.target.value)} placeholder="00000-000" inputMode="numeric" />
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
          <label>
            Faixa de CEP: de
            <input value={form.cep_ini} onChange={mudar('cep_ini')} placeholder="75000-000" inputMode="numeric" />
          </label>
          <label>
            até
            <input value={form.cep_fim} onChange={mudar('cep_fim')} placeholder="75999-999" inputMode="numeric" />
            <small className="muted">Usa o CEP de entrega do cliente no ERP.</small>
          </label>
        </div>

        <h3>Quando vale</h3>
        <div className="form-grid">
          {campoNum('valor_min', 'Total a partir de (R$)')}
          {campoNum('valor_max', 'Total até (R$)', undefined, 'Sem limite')}
          {campoNum('peso_min', 'Peso a partir de (kg)')}
          {campoNum('peso_max', 'Peso até (kg)', 'Faixas de peso montam a tabela de frete-peso.', 'Sem limite')}
        </div>

        <h3>Preço</h3>
        <div className="form-grid">
          {campoNum('valor_fixo', 'Valor fixo (R$)', 'Frete da faixa ou taxa de despacho.')}
          {campoNum('percentual', '% da nota', 'Frete-valor + GRIS (ex.: 0,3% + 0,3%).')}
          {campoNum('valor_kg', 'R$ por kg')}
          {campoNum('pedagio_100kg', 'Pedágio por 100 kg (R$)', 'Cobrado por fração de 100 kg.')}
          {campoNum('minimo', 'Frete mínimo (R$)')}
          {campoNum('gratis_acima', 'Grátis (CIF) a partir de (R$)', 'Vazio: nunca grátis.', 'Nunca')}
          {campoNum('prazo_dias', 'Prazo (dias úteis)', undefined, '—')}
          {campoNum('prioridade', 'Prioridade', 'Menor vence no empate.')}
        </div>

        <div style={{ display: 'flex', gap: 16, margin: '12px 0' }}>
          <label className="inline-check">
            <input type="checkbox" checked={form.padrao} onChange={(e) => setForm((f) => ({ ...f, padrao: e.target.checked }))} />
            Padrão (já vem escolhida)
          </label>
          <label className="inline-check">
            <input type="checkbox" checked={form.ativo} onChange={(e) => setForm((f) => ({ ...f, ativo: e.target.checked }))} />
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

/* ── Simulador ─────────────────────────────────────────────────────── */

function Simulador() {
  const [form, setForm] = useState({ codparc: '', total: '', peso: '', codcid: '', nunota: '' });
  const [erro, setErro] = useState<string | null>(null);
  const sim = useMutation({
    mutationFn: simularFrete,
    onMutate: () => setErro(null),
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível simular')),
  });
  const mudar = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const codparc = numero(form.codparc);
    const total = numero(form.total) ?? 0;
    if (!codparc || !Number.isInteger(codparc) || Number.isNaN(total)) {
      setErro('Informe o código do cliente e o total.');
      return;
    }
    const opc = (v: string) => {
      const x = numero(v);
      return x == null || Number.isNaN(x) || x <= 0 ? undefined : x;
    };
    sim.mutate({ codparc, total, peso: opc(form.peso), codcid: opc(form.codcid), nunota: opc(form.nunota) });
  }

  return (
    <section className="card">
      <h2>Simulador</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Mostra o frete que o app e a loja vão oferecer para o cliente, e o que cada fonte calculou.
      </p>
      <form onSubmit={onSubmit} className="form-grid">
        <label>
          Cliente (CODPARC)
          <input inputMode="numeric" value={form.codparc} onChange={mudar('codparc')} />
        </label>
        <label>
          Total do pedido (R$)
          <input inputMode="decimal" value={form.total} onChange={mudar('total')} />
        </label>
        <label>
          Peso bruto (kg)
          <input inputMode="decimal" value={form.peso} onChange={mudar('peso')} placeholder="Opcional" />
        </label>
        <label>
          Cidade de entrega (CODCID)
          <input inputMode="numeric" value={form.codcid} onChange={mudar('codcid')} placeholder="A do cliente" />
        </label>
        <label>
          Pedido no ERP (NUNOTA)
          <input inputMode="numeric" value={form.nunota} onChange={mudar('nunota')} placeholder="Para o simulador do Sankhya" />
        </label>
        <div style={{ alignSelf: 'end' }}>
          <button type="submit" className="btn btn-primary" disabled={sim.isPending}>
            {sim.isPending ? 'Calculando…' : 'Simular'}
          </button>
        </div>
      </form>
      {erro ? (
        <p className="error" role="alert">
          {erro}
        </p>
      ) : null}
      {sim.data ? <ResultadoSimulacao r={sim.data} /> : null}
    </section>
  );
}

function ResultadoSimulacao({ r }: { r: SimulacaoFrete }) {
  if (!r.destino) return <p className="error">Cliente sem cidade no ERP: não há frete.</p>;
  return (
    <div style={{ marginTop: 16 }}>
      <p className="muted">
        Destino: cidade {r.destino.codcid}, UF {r.destino.coduf}
        {r.destino.cep ? `, CEP ${cepFmt(r.destino.cep)}` : ''}.
      </p>
      <h3>O cliente vê</h3>
      <TabelaOpcoes opcoes={r.opcoes} vazio="Nenhuma opção de entrega para este cliente." />

      <h3>Por fonte</h3>
      <ul>
        <li>
          <strong>Simulador do Sankhya:</strong>{' '}
          {r.sankhya_erp == null
            ? r.config.simulacaoErp
              ? 'não consultado (informe o NUNOTA).'
              : 'desligado.'
            : r.sankhya_erp.ok
              ? `${r.sankhya_erp.opcoes.length} opção(ões)${r.sankhya_erp.opcoes.length ? '' : ' — o ERP não achou tabela'}.`
              : `erro do ERP: ${r.sankhya_erp.erro}`}
        </li>
        <li>
          <strong>Tabelas do Sankhya:</strong>{' '}
          {r.sankhya == null
            ? r.config.sankhya
              ? 'não usadas (o simulador do Sankhya já respondeu).'
              : 'desligadas.'
            : `${r.sankhya.opcoes.length} opção(ões).`}
          {r.sankhya?.avisos.length ? (
            <ul>
              {r.sankhya.avisos.map((a) => (
                <li key={a} className="muted">
                  {a}
                </li>
              ))}
            </ul>
          ) : null}
        </li>
        <li>
          <strong>Frete próprio:</strong>{' '}
          {r.proprio == null
            ? r.config.proprio === 'desligado'
              ? 'desligado.'
              : 'não usado (o Sankhya teve opção).'
            : `${r.proprio.opcoes.length} opção(ões).`}
        </li>
      </ul>
    </div>
  );
}

function TabelaOpcoes({ opcoes, vazio }: { opcoes: OpcaoFrete[]; vazio: string }) {
  if (!opcoes.length) return <p className="status-blocked">{vazio}</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Transportadora</th>
            <th>Frete</th>
            <th>Prazo</th>
            <th>Fonte</th>
            <th>Conta</th>
          </tr>
        </thead>
        <tbody>
          {opcoes.map((o) => (
            <tr key={`${o.origem}-${o.codparc}`}>
              <td>
                {o.nome} ({o.codparc}){o.padrao ? <span className="muted"> · padrão</span> : null}
              </td>
              <td>
                {o.cif_fob === 'C' ? 'Grátis (CIF)' : moeda(o.vlrfrete)}
                {o.cif_fob === 'F' && o.minimo_cif > 0 ? (
                  <div className="muted">grátis a partir de {moeda(o.minimo_cif)}</div>
                ) : null}
              </td>
              <td>{o.prazo ?? '—'}</td>
              <td>{ORIGEM[o.origem]}</td>
              <td>
                <code>{o.calculo}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
