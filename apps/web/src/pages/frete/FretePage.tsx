import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  alterarRegraFreteB2b,
  apiErrorMessage,
  buscarCep,
  buscarTransportadoras,
  criarRegraFreteB2b,
  getConectoresFrete,
  getConfigFrete,
  getOrigemFrete,
  listProdutosSemPeso,
  gravarMedidasProduto,
  type CampoMedida,
  listRegrasFreteB2b,
  removerRegraFreteB2b,
  salvarConfigFrete,
  simularFrete,
  type ConfigConectorFrete,
  type ConectorFreteId,
  type ConfigFrete,
  type StatusConectorFrete,
  type EnderecoCep,
  type OpcaoFrete,
  type ProdutoSemPeso,
  type RegraFreteB2b,
  type SalvarRegraFreteB2b,
  type SimulacaoFrete,
} from '../../lib/api';
import FreteSankhyaPage from './FreteSankhyaPage';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/sonner';
import { confirmar } from '@/lib/dialogos';

type Aba = 'config' | 'regras' | 'simulador' | 'sem-peso' | 'sankhya';

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
const cepFmt = (c: string | null) => (c ? `${c.slice(0, 5)}-${c.slice(5)}` : '');

const ORIGEM: Record<OpcaoFrete['origem'], string> = {
  sankhya: 'Tabela do Sankhya',
  sankhya_erp: 'Simulador do Sankhya',
  proprio: 'Frete próprio',
  conector: 'Conector',
  retirada: 'Retirar no local',
  a_combinar: 'A combinar',
};

const NOME_CONECTOR: Record<ConectorFreteId, string> = {
  melhor_envio: 'Melhor Envio',
  superfrete: 'SuperFrete',
};

/**
 * Empresas que os conectores devolvem (cotação real do Melhor Envio em
 * 19/12/2026); cada uma vira uma transportadora do ERP. As outras vão para
 * "Outras empresas".
 */
const EMPRESAS_CONECTOR = ['Correios', 'Jadlog', 'Loggi', 'J&T', 'LATAM Cargo', 'Azul Cargo', 'Total Express'];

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
    { id: 'sem-peso', nome: 'Produtos sem peso' },
    { id: 'sankhya', nome: 'Tabelas do Sankhya' },
  ];
  return (
    <div className="page">
      <header className="page-header">
        <h1>Frete</h1>
        <p className="muted">
          O frete vem primeiro do Sankhya (tabelas para cálculo de frete). Quando o Sankhya não tem
          rota para o cliente, entra o frete próprio do B2B, cadastrado aqui por transportadora.
          Pacotes leves podem ser cotados pelo Melhor Envio ou SuperFrete, e o cliente pode retirar
          no local ou deixar o frete a combinar.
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
          {aba === 'sem-peso' ? <ProdutosSemPeso /> : null}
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
  const status = useQuery({ queryKey: ['frete-conectores'], queryFn: getConectoresFrete });
  const origem = useQuery({ queryKey: ['frete-origem'], queryFn: getOrigemFrete });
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
      <p className="error" role="alert">{apiErrorMessage(atual.error, 'Não foi possível ler a configuração do frete')}</p>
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
      <ol className="muted">
        <li>Simulador do Sankhya, se ligado e o pedido já estiver no ERP.</li>
        <li>Tabelas para cálculo de frete do Sankhya, calculadas no B2B.</li>
        <li>Frete próprio do B2B, conforme a opção abaixo.</li>
        <li>Conectores de pacote (Melhor Envio, SuperFrete), para as transportadoras que faltaram.</li>
        <li>Retirar no local e frete a combinar, no fim da lista.</li>
      </ol>

      <fieldset>
        <legend>Sankhya</legend>
        <label className="inline-check">
          <input type="checkbox" checked={form.sankhya} onChange={(e) => muda('sankhya', e.target.checked)} />
          Usar as tabelas para cálculo de frete do Sankhya
        </label>
        <div className="opcoes" style={{ margin: '8px 0 0 24px' }}>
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
        <div className="opcoes">
          {(
            [
              ['reserva', 'Só quando o Sankhya não tiver opção para o cliente (recomendado)'],
              ['sempre', 'Sempre, junto com o Sankhya, para as transportadoras que ele não trouxer'],
              ['desligado', 'Nunca'],
            ] as const
          ).map(([v, t]) => (
            <label key={v} className="inline-check">
              <input type="radio" name="proprio" checked={form.proprio === v} onChange={() => muda('proprio', v)} />
              {t}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset style={{ marginTop: 12 }}>
        <legend>Sem transportadora</legend>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={form.retirada.ativo}
            onChange={(e) => muda('retirada', { ...form.retirada, ativo: e.target.checked })}
          />
          Oferecer "Retirar no local" (sem frete; o cliente busca a mercadoria)
        </label>
        <label className="campo" style={{ margin: '4px 0 0 24px' }}>
          Texto para o cliente
          <input
            value={form.retirada.descricao}
            maxLength={200}
            disabled={!form.retirada.ativo}
            onChange={(e) => muda('retirada', { ...form.retirada, descricao: e.target.value })}
            placeholder="Ex.: Rua A, 100 — seg. a sex., 8h às 17h"
          />
        </label>
        <label className="inline-check" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={form.aCombinar.ativo}
            onChange={(e) => muda('aCombinar', { ...form.aCombinar, ativo: e.target.checked })}
          />
          Oferecer "Frete a combinar" (o pedido vai sem frete e a empresa fecha antes de confirmar)
        </label>
        <div className="opcoes" style={{ margin: '4px 0 0 24px' }}>
          {(
            [
              ['sem_opcao', 'Só quando não houver outra opção de entrega (recomendado)'],
              ['sempre', 'Sempre, no fim da lista'],
            ] as const
          ).map(([v, t]) => (
            <label key={v} className="inline-check">
              <input
                type="radio"
                name="aCombinar"
                checked={form.aCombinar.quando === v}
                disabled={!form.aCombinar.ativo}
                onChange={() => muda('aCombinar', { ...form.aCombinar, quando: v })}
              />
              {t}
            </label>
          ))}
          <label className="campo">
            Texto para o cliente
            <input
              value={form.aCombinar.descricao}
              maxLength={200}
              disabled={!form.aCombinar.ativo}
              onChange={(e) => muda('aCombinar', { ...form.aCombinar, descricao: e.target.value })}
              placeholder="Ex.: O vendedor entra em contato com o valor do frete."
            />
          </label>
        </div>
      </fieldset>

      <CamposPeso peso={form.peso} onChange={(p) => muda('peso', p)} />

      <p className="muted" data-testid="origem-conectores">
        <strong>Origem dos pacotes (Melhor Envio e SuperFrete):</strong>{' '}
        {origem.isLoading
          ? 'lendo a empresa no Sankhya…'
          : origem.error
            ? apiErrorMessage(origem.error, 'não foi possível ler a empresa no Sankhya')
            : !origem.data?.encontrada
              ? `empresa ${origem.data?.codemp} não encontrada no Sankhya.`
              : origem.data.cep
                ? `empresa ${origem.data.codemp} – ${origem.data.nome}, CEP ${cepFmt(origem.data.cep)}.`
                : `a empresa ${origem.data.codemp} – ${origem.data.nome} está sem CEP no cadastro do Sankhya: os conectores não cotam até ele ser preenchido.`}{' '}
        Vem do cadastro da empresa vendedora no Sankhya (a empresa do pedido; padrão em Configurações → ERP).
      </p>

      {form.conectores.map((c, i) => (
        <CamposConector
          key={c.id}
          c={c}
          status={status.data?.find((x) => x.id === c.id) ?? null}
          onChange={(novo) => muda('conectores', form.conectores.map((x, j) => (j === i ? novo : x)))}
        />
      ))}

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

/** Peso de reserva para produto sem peso bruto no cadastro do ERP. */
function CamposPeso({ peso, onChange }: { peso: ConfigFrete['peso']; onChange: (p: ConfigFrete['peso']) => void }) {
  const [grupo, setGrupo] = useState('');
  const [kg, setKg] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  function incluir() {
    const g = numero(grupo);
    const p = numero(kg);
    if (!g || !Number.isInteger(g) || g <= 0 || !p || Number.isNaN(p) || p <= 0) {
      setErro('Informe o código do grupo e o peso por unidade (kg).');
      return;
    }
    setErro(null);
    onChange({
      ...peso,
      porGrupo: [...peso.porGrupo.filter((x) => x.codgrupoprod !== g), { codgrupoprod: g, peso: p }],
    });
    setGrupo('');
    setKg('');
  }
  return (
    <fieldset className="fieldset">
      <legend>Produto sem peso no cadastro</legend>
      <p className="muted" style={{ marginTop: 0 }}>
        Sem o peso bruto, o frete usa o peso líquido do cadastro; sem ele, o peso do grupo do
        produto; sem ele, o peso padrão. Veja a lista na aba "Produtos sem peso" e complete o
        cadastro no Sankhya.
      </p>
      <div className="form-grid">
        <label>
          Peso padrão por unidade (kg)
          <input
            inputMode="decimal"
            value={peso.padrao ?? ''}
            onChange={(e) => {
              const v = numero(e.target.value);
              onChange({ ...peso, padrao: v != null && !Number.isNaN(v) && v > 0 ? v : null });
            }}
            placeholder="Vazio: não estima"
          />
        </label>
        <label>
          Acréscimo no frete com peso estimado (%)
          <input
            type="number"
            min={0}
            max={200}
            value={peso.acrescimoEstimadoPct}
            onChange={(e) => onChange({ ...peso, acrescimoEstimadoPct: Math.max(0, Number(e.target.value) || 0) })}
          />
        </label>
      </div>
      <h3 style={{ marginBottom: 4 }}>Peso por grupo de produto</h3>
      {peso.porGrupo.length ? (
        <div className="table-wrap">
<table className="table">
          <thead>
            <tr>
              <th>Grupo (código)</th>
              <th>Peso por unidade</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {peso.porGrupo.map((g) => (
              <tr key={g.codgrupoprod}>
                <td>{g.codgrupoprod}</td>
                <td>{num(g.peso)} kg</td>
                <td>
                  <button
                    type="button"
                    className="btn btn-link"
                    onClick={() => onChange({ ...peso, porGrupo: peso.porGrupo.filter((x) => x !== g) })}
                  >
                    Remover
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
</div>
      ) : (
        <p className="muted">Nenhum grupo com peso.</p>
      )}
      <div className="form-grid">
        <label>
          Código do grupo
          <input inputMode="numeric" value={grupo} onChange={(e) => setGrupo(e.target.value)} />
        </label>
        <label>
          Peso por unidade (kg)
          <input inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} />
        </label>
        <div style={{ alignSelf: 'end' }}>
          <button type="button" className="btn" onClick={incluir}>
            Incluir grupo
          </button>
        </div>
      </div>
      {erro ? (
        <p className="error" role="alert">
          {erro}
        </p>
      ) : null}
    </fieldset>
  );
}

/* ── Produtos sem peso ─────────────────────────────────────────────── */

const POR_PAGINA = 50;
const FONTE_PESO = { liquido: 'peso líquido', grupo: 'peso do grupo', padrao: 'peso padrão' } as const;
const mm = (v: number | null) => (v == null ? '—' : `${num(v)} mm`);
const kgTxt = (v: number | null) => (v == null ? '—' : `${num(v)} kg`);

/** Campo de CSV com aspas quando precisa (separador ;, como o Excel em pt-BR). */
export function campoCsv(v: string | number | null): string {
  if (v == null) return '';
  const s = typeof v === 'number' ? String(v).replace('.', ',') : v;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvSemPeso(itens: ProdutoSemPeso[]): string {
  const cab = ['Código', 'Descrição', 'Referência', 'Marca', 'Grupo', 'Nome do grupo', 'Peso bruto (kg)', 'Peso líquido (kg)', 'Altura (mm)', 'Largura (mm)', 'Espessura (mm)'];
  const linhas = itens.map((p) =>
    [p.codprod, p.descrprod, p.referencia, p.marca, p.codgrupoprod, p.grupo, p.pesobruto, p.pesoliq, p.altura, p.largura, p.espessura]
      .map(campoCsv)
      .join(';'),
  );
  return [cab.join(';'), ...linhas].join('\r\n');
}

const CAMPOS_EDICAO: { campo: CampoMedida; rotulo: string; unidade: string }[] = [
  { campo: 'pesobruto', rotulo: 'Peso bruto', unidade: 'kg' },
  { campo: 'pesoliq', rotulo: 'Peso líquido', unidade: 'kg' },
  { campo: 'altura', rotulo: 'Altura', unidade: 'mm' },
  { campo: 'largura', rotulo: 'Largura', unidade: 'mm' },
  { campo: 'espessura', rotulo: 'Espessura (comprimento)', unidade: 'mm' },
];

const textoNumero = (v: number | null) => (v == null ? '' : String(v).replace('.', ','));

/** Janela que grava peso e medidas no cadastro do produto do Sankhya. */
export function EditarMedidas({
  produto,
  onFechar,
}: {
  produto: ProdutoSemPeso | null;
  onFechar: () => void;
}) {
  const qc = useQueryClient();
  const [textos, setTextos] = useState<Record<CampoMedida, string>>({
    pesobruto: '',
    pesoliq: '',
    altura: '',
    largura: '',
    espessura: '',
  });
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!produto) return;
    setErro(null);
    setTextos({
      pesobruto: textoNumero(produto.pesobruto),
      pesoliq: textoNumero(produto.pesoliq),
      altura: textoNumero(produto.altura),
      largura: textoNumero(produto.largura),
      espessura: textoNumero(produto.espessura),
    });
  }, [produto]);

  const salvar = useMutation({
    mutationFn: () => {
      const p = produto!;
      const valores: Partial<Record<CampoMedida, number>> = {};
      const anteriores: Partial<Record<CampoMedida, number | null>> = {};
      for (const { campo, rotulo } of CAMPOS_EDICAO) {
        const t = textos[campo].trim();
        if (t === textoNumero(p[campo])) continue;
        const n = numero(t);
        if (!t || n == null || Number.isNaN(n) || n <= 0) {
          throw new Error(`${rotulo}: informe um número maior que zero.`);
        }
        valores[campo] = n;
        anteriores[campo] = p[campo];
      }
      if (!Object.keys(valores).length) throw new Error('Nada mudou.');
      return gravarMedidasProduto(p.codprod, valores, anteriores);
    },
    onSuccess: () => {
      toast.success(`Produto ${produto!.codprod} atualizado no Sankhya.`);
      void qc.invalidateQueries({ queryKey: ['frete-sem-peso'] });
      onFechar();
    },
    onError: (e) => {
      setErro(e instanceof Error && !('response' in e) ? e.message : apiErrorMessage(e, 'Não foi possível gravar'));
      void qc.invalidateQueries({ queryKey: ['frete-sem-peso'] });
    },
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    salvar.mutate();
  }

  return (
    <Dialog open={!!produto} onOpenChange={(aberto) => (!aberto ? onFechar() : undefined)}>
      <DialogContent>
        <form onSubmit={enviar}>
          <DialogHeader>
            <DialogTitle>
              Produto {produto?.codprod}
            </DialogTitle>
            <DialogDescription>
              {produto?.descrprod ?? ''} — grava no cadastro do produto no Sankhya. Peso em kg,
              medidas em mm.
            </DialogDescription>
          </DialogHeader>
          <div className="form-grid" style={{ marginTop: 12 }}>
            {CAMPOS_EDICAO.map(({ campo, rotulo, unidade }) => (
              <label key={campo}>
                {rotulo} ({unidade})
                <input
                  inputMode="decimal"
                  value={textos[campo]}
                  onChange={(e) => setTextos({ ...textos, [campo]: e.target.value })}
                />
              </label>
            ))}
          </div>
          {erro ? (
            <p className="error" role="alert">
              {erro}
            </p>
          ) : null}
          <DialogFooter>
            <button type="button" className="btn" onClick={onFechar} disabled={salvar.isPending}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={salvar.isPending}>
              {salvar.isPending ? 'Gravando…' : 'Gravar no Sankhya'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ProdutosSemPeso() {
  const [filtro, setFiltro] = useState<'sem_peso' | 'sem_medidas'>('sem_peso');
  const [busca, setBusca] = useState('');
  const [grupo, setGrupo] = useState('');
  const [pagina, setPagina] = useState(1);
  const [exportando, setExportando] = useState(false);
  const [erroCsv, setErroCsv] = useState<string | null>(null);
  const [editando, setEditando] = useState<ProdutoSemPeso | null>(null);
  const g = numero(grupo);
  const params = {
    filtro,
    busca: busca.trim() || undefined,
    grupo: g && Number.isInteger(g) && g > 0 ? g : undefined,
  };
  const q = useQuery({
    queryKey: ['frete-sem-peso', params, pagina],
    queryFn: () => listProdutosSemPeso({ ...params, pagina, por_pagina: POR_PAGINA }),
  });
  const r = q.data;
  const paginas = r ? Math.max(1, Math.ceil(r.total / POR_PAGINA)) : 1;

  async function exportar() {
    setExportando(true);
    setErroCsv(null);
    try {
      const tudo = await listProdutosSemPeso({ ...params, pagina: 1, por_pagina: 20000 });
      const blob = new Blob(['\ufeff' + csvSemPeso(tudo.itens)], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filtro === 'sem_peso' ? 'produtos-sem-peso.csv' : 'produtos-sem-medidas.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErroCsv(apiErrorMessage(e, 'Não foi possível exportar'));
    } finally {
      setExportando(false);
    }
  }

  return (
    <section className="card">
      <EditarMedidas produto={editando} onFechar={() => setEditando(null)} />
      <h2>Produtos sem peso</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Produtos ativos de revenda sem peso bruto no cadastro do Sankhya, ou com peso mas sem
        altura, largura e espessura. Em "Preencher", o B2B grava direto no cadastro do produto no
        Sankhya. O que for corrigido no próprio Sankhya chega aqui na próxima sincronização do
        catálogo (a cada 15 minutos).
      </p>
      {r ? (
        <p>
          <strong>{r.sem_peso}</strong> sem peso bruto e <strong>{r.sem_medidas}</strong> com medidas
          incompletas, de {r.lidos} produtos lidos.
          {r.pendentes ? ` ${r.pendentes} produto(s) ainda esperam a próxima carga completa do catálogo.` : ''}
        </p>
      ) : null}
      <div className="form-grid">
        <label>
          Mostrar
          <select
            value={filtro}
            onChange={(e) => {
              setFiltro(e.target.value as typeof filtro);
              setPagina(1);
            }}
          >
            <option value="sem_peso">Sem peso bruto</option>
            <option value="sem_medidas">Com peso, sem medidas</option>
          </select>
        </label>
        <label>
          Buscar
          <input
            value={busca}
            maxLength={60}
            onChange={(e) => {
              setBusca(e.target.value);
              setPagina(1);
            }}
            placeholder="Código, descrição, marca ou referência"
          />
        </label>
        <label>
          Grupo (código)
          <input
            inputMode="numeric"
            value={grupo}
            onChange={(e) => {
              setGrupo(e.target.value);
              setPagina(1);
            }}
          />
        </label>
        <div style={{ alignSelf: 'end' }}>
          <button type="button" className="btn" onClick={exportar} disabled={exportando || !r?.total}>
            {exportando ? 'Exportando…' : 'Exportar CSV'}
          </button>
        </div>
      </div>
      {erroCsv ? (
        <p className="error" role="alert">
          {erroCsv}
        </p>
      ) : null}
      {q.error ? (
        <p className="error" role="alert">
          {apiErrorMessage(q.error, 'Não foi possível ler os produtos')}
        </p>
      ) : q.isLoading ? (
        <p className="muted">Carregando…</p>
      ) : r && r.itens.length ? (
        <>
          <div className="table-wrap">
<table className="table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Descrição</th>
                <th>Grupo</th>
                <th>Peso bruto</th>
                <th>Peso líquido</th>
                <th>Altura</th>
                <th>Largura</th>
                <th>Espessura</th>
                <th aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {r.itens.map((p) => (
                <tr key={p.codprod}>
                  <td>{p.codprod}</td>
                  <td>
                    {p.descrprod ?? '—'}
                    {p.referencia || p.marca ? (
                      <div className="muted">{[p.referencia, p.marca].filter(Boolean).join(' · ')}</div>
                    ) : null}
                  </td>
                  <td>{p.codgrupoprod == null ? '—' : `${p.codgrupoprod}${p.grupo ? ` – ${p.grupo}` : ''}`}</td>
                  <td>{kgTxt(p.pesobruto)}</td>
                  <td>{kgTxt(p.pesoliq)}</td>
                  <td>{mm(p.altura)}</td>
                  <td>{mm(p.largura)}</td>
                  <td>{mm(p.espessura)}</td>
                  <td>
                    <button type="button" className="btn" onClick={() => setEditando(p)}>
                      Preencher
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
            <button type="button" className="btn" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>
              Anterior
            </button>
            <span className="muted">
              Página {pagina} de {paginas} ({r.total} produto(s))
            </span>
            <button type="button" className="btn" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>
              Próxima
            </button>
          </div>
        </>
      ) : (
        <p className="muted">Nenhum produto nesta lista.</p>
      )}
    </section>
  );
}

/** Um conector de pacotes: token no servidor, origem, ajuste e transportadoras do ERP. */
function CamposConector({
  c,
  status,
  onChange,
}: {
  c: ConfigConectorFrete;
  status: StatusConectorFrete | null;
  onChange: (c: ConfigConectorFrete) => void;
}) {
  const nome = NOME_CONECTOR[c.id];
  // Nomes das transportadoras escolhidas nesta tela (o config só guarda o código).
  const [nomes, setNomes] = useState<Record<number, string>>({});
  const muda = <K extends keyof ConfigConectorFrete>(k: K, v: ConfigConectorFrete[K]) => onChange({ ...c, [k]: v });
  const numeroOu = (v: string, padrao: number) => {
    const n = numero(v);
    return n == null || Number.isNaN(n) ? padrao : n;
  };
  const transp = (codparc: number | null) =>
    codparc ? { codparc, nome: nomes[codparc] ?? `Transportadora ${codparc}` } : null;
  const escolher = (empresa: string | null) => (t: { codparc: number; nome: string } | null) => {
    if (t) setNomes((n) => ({ ...n, [t.codparc]: t.nome }));
    if (empresa == null) return muda('codparcPadrao', t?.codparc ?? null);
    const resto = c.mapa.filter((m) => m.empresa !== empresa);
    muda('mapa', t ? [...resto, { empresa, codparctransp: t.codparc }] : resto);
  };
  const id = `conector-${c.id}`;

  return (
    <fieldset style={{ marginTop: 12 }} aria-labelledby={`${id}-titulo`}>
      <legend id={`${id}-titulo`}>{nome} (pacotes até {num(c.pesoMax)} kg)</legend>
      <p className="muted" style={{ marginTop: 0 }}>
        {status == null
          ? 'Verificando o token…'
          : status.configurado
            ? `Token configurado no servidor · ambiente: ${status.ambiente === 'producao' ? 'produção' : 'sandbox (teste)'}.`
            : `Sem token no servidor: peça ao suporte para configurar o token do ${nome}.`}
      </p>
      <label className="inline-check">
        <input type="checkbox" checked={c.ativo} onChange={(e) => muda('ativo', e.target.checked)} />
        Cotar pelo {nome}
      </label>
      <div className="form-grid" style={{ marginTop: 8 }}>
        <label>
          Serviços (códigos)
          <input value={c.servicos} onChange={(e) => muda('servicos', e.target.value)} placeholder="Todos os da conta" />
        </label>
        <label>
          Acréscimo/desconto (%)
          <input inputMode="decimal" defaultValue={String(c.ajustePct)} onBlur={(e) => muda('ajustePct', numeroOu(e.target.value, 0))} />
        </label>
        <label>
          Dias a mais no prazo
          <input inputMode="numeric" defaultValue={String(c.prazoExtra)} onBlur={(e) => muda('prazoExtra', numeroOu(e.target.value, 0))} />
        </label>
        <label>
          Peso máximo do pedido (kg)
          <input inputMode="decimal" defaultValue={String(c.pesoMax)} onBlur={(e) => muda('pesoMax', numeroOu(e.target.value, 30))} />
        </label>
        <label>
          Caixa padrão (cm): altura × largura × comprimento
          <span style={{ display: 'flex', gap: 4 }}>
            {(['altura', 'largura', 'comprimento'] as const).map((k) => (
              <input key={k} aria-label={`Caixa padrão: ${k}`} inputMode="decimal" defaultValue={String(c.caixa[k])}
                onBlur={(e) => muda('caixa', { ...c.caixa, [k]: numeroOu(e.target.value, c.caixa[k]) })} />
            ))}
          </span>
        </label>
      </div>
      <small className="muted" style={{ display: 'block' }}>
        A caixa padrão vale para produto sem medidas no cadastro do ERP. Produto sem peso bruto no
        cadastro impede a cotação pelo {nome}.
      </small>
      <h4>Transportadora do ERP de cada empresa</h4>
      <small className="muted" style={{ display: 'block', marginBottom: 8 }}>
        O pedido grava a transportadora do ERP. Empresa sem transportadora (nem a padrão) não aparece
        para o cliente.
      </small>
      {EMPRESAS_CONECTOR.map((empresa) => (
        <div key={empresa} style={{ marginBottom: 8 }}>
          <strong>{empresa}</strong>
          <EscolherTransportadora
            rotulo={`Transportadora do ERP para ${empresa}`}
            valor={transp(c.mapa.find((m) => m.empresa === empresa)?.codparctransp ?? null)}
            onChange={escolher(empresa)}
          />
        </div>
      ))}
      <div>
        <strong>Outras empresas</strong>
        <EscolherTransportadora
          rotulo="Transportadora padrão do ERP"
          valor={transp(c.codparcPadrao)}
          onChange={escolher(null)}
        />
      </div>
    </fieldset>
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
      {remover.error ? <p className="error" role="alert">{apiErrorMessage(remover.error, 'Não foi possível remover')}</p> : null}
      {aviso ? <p className="status-ok">{aviso}</p> : null}
      {regras.isLoading ? <p className="muted">Carregando…</p> : null}
      {regras.error ? (
        <p className="error" role="alert">{apiErrorMessage(regras.error, 'Não foi possível carregar as regras')}</p>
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
                      onClick={async () => {
                        const sim = await confirmar({
                          titulo: 'Remover esta regra de frete?',
                          descricao: `${r.transportadora ?? `Parceiro ${r.codparctransp}`}, ${destinoTexto(r)}`,
                          acao: 'Remover',
                          perigo: true,
                        });
                        if (sim) remover.mutate(r.id);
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

/** Transportadora ativa do ERP, por busca (nome, razão social ou CNPJ). */
function EscolherTransportadora({
  valor,
  onChange,
  rotulo = 'Buscar transportadora do ERP',
}: {
  valor: { codparc: number; nome: string } | null;
  onChange: (t: { codparc: number; nome: string } | null) => void;
  rotulo?: string;
}) {
  const [busca, setBusca] = useState('');
  // Foco no campo só depois de "Trocar": na abertura, quem cuida é o Dialog.
  const [trocou, setTrocou] = useState(false);
  const termo = busca.trim();
  const transportadoras = useQuery({
    queryKey: ['transportadoras', termo],
    queryFn: () => buscarTransportadoras(termo, 15),
    enabled: termo.length >= 2,
  });
  if (valor) {
    return (
      <p style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <strong>
          {valor.nome} ({valor.codparc})
        </strong>
        <button type="button" className="btn" onClick={() => { setTrocou(true); onChange(null); }}>
          Trocar
        </button>
      </p>
    );
  }
  return (
    <>
      <label>
        {rotulo}
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Nome, razão social ou CNPJ (2 letras ou mais)"
          autoFocus={trocou}
        />
      </label>
      {termo.length >= 2 ? (
        <div style={{ margin: '6px 0 12px' }}>
          {transportadoras.isLoading ? <p className="muted">Buscando…</p> : null}
          {transportadoras.data?.length === 0 ? <p className="muted">Nenhuma transportadora ativa encontrada.</p> : null}
          <ul className="link-list" style={{ listStyle: 'none', paddingLeft: 0 }}>
            {(transportadoras.data ?? []).map((t) => (
              <li key={t.codparc}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ color: 'inherit', width: '100%', justifyContent: 'flex-start' }}
                  onClick={() => {
                    onChange({ codparc: t.codparc, nome: t.nomeparc });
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
  );
}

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
    <Dialog open onOpenChange={(aberto) => (!aberto ? aoFechar() : undefined)}>
      <DialogContent className="max-w-[820px]" aria-describedby={undefined}>
        <form className="grid gap-3" onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>{regra ? 'Editar regra de frete' : 'Nova regra de frete'}</DialogTitle>
          </DialogHeader>

          <h3>Transportadora</h3>
          <EscolherTransportadora valor={transp} onChange={setTransp} />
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

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, margin: '12px 0' }}>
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
          <DialogFooter className="gap-2">
            <button type="button" className="btn" onClick={aoFechar}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={salvar.isPending}>
              {salvar.isPending ? 'Salvando…' : 'Salvar regra'}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ── Simulador ─────────────────────────────────────────────────────── */

function Simulador() {
  const [form, setForm] = useState({ codparc: '', total: '', peso: '', itens: '', codcid: '', nunota: '' });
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
    const itens = form.itens.replace(/\s+/g, '');
    sim.mutate({
      codparc,
      total,
      peso: opc(form.peso),
      itens: itens || undefined,
      codcid: opc(form.codcid),
      nunota: opc(form.nunota),
    });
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
          Itens (produto:quantidade[:unidade])
          <input value={form.itens} onChange={mudar('itens')} placeholder="Ex.: 240:2, 315:1:CX" />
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
  if (!r.destino) return <p className="error" role="alert">Cliente sem cidade no ERP: não há frete.</p>;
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
        {r.config.conectores.map((c) => {
          const res = r.conectores.find((x) => x.id === c.id);
          return (
            <li key={c.id}>
              <strong>{NOME_CONECTOR[c.id]}:</strong>{' '}
              {!c.ativo
                ? 'desligado.'
                : !res
                  ? 'não consultado.'
                  : res.erro
                    ? res.erro
                    : `${res.opcoes.length} opção(ões)${res.usado ? '' : ' (o Sankhya ou o outro conector já tinha a transportadora)'}${res.cep_origem ? `, saindo do CEP ${cepFmt(res.cep_origem)}` : ''}.`}
              {res?.cotacoes.length ? (
                <ul>
                  {res.cotacoes.map((q) => (
                    <li key={q.servico_id} className="muted">
                      {q.empresa} · {q.servico}: {q.valor != null ? `${moeda(q.valor)}${q.prazo_dias != null ? `, ${q.prazo_dias} dia(s)` : ''}` : q.erro}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
        <li>
          <strong>Retirar no local:</strong> {r.config.retirada.ativo ? 'ligado.' : 'desligado.'}{' '}
          <strong>Frete a combinar:</strong>{' '}
          {r.config.aCombinar.ativo
            ? r.config.aCombinar.quando === 'sempre'
              ? 'sempre.'
              : 'só sem outra opção.'
            : 'desligado.'}
        </li>
      </ul>
      {r.volumes ? (
        <p className="muted">
          Itens: {r.volumes.produtos} produto(s) com peso, {num(r.volumes.peso)} kg
          {r.volumes.sem_peso.length ? `; sem peso no cadastro: ${r.volumes.sem_peso.join(', ')}` : ''}.
          {r.volumes.estimados?.length
            ? ` Peso estimado: ${r.volumes.estimados
                .map((e) => `${e.codprod} (${num(e.peso)} kg, ${FONTE_PESO[e.fonte]})`)
                .join(', ')}.`
            : ''}
        </p>
      ) : null}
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
                {o.nome}
                {o.codparc > 0 ? ` (${o.codparc})` : ''}
                {o.padrao ? <span className="muted"> · padrão</span> : null}
              </td>
              <td>
                {o.origem === 'retirada'
                  ? 'Sem frete (retira)'
                  : o.origem === 'a_combinar'
                    ? 'A combinar'
                    : o.cif_fob === 'C'
                      ? 'Grátis (CIF)'
                      : moeda(o.vlrfrete)}
                {o.cif_fob === 'F' && o.minimo_cif > 0 ? (
                  <div className="muted">grátis a partir de {moeda(o.minimo_cif)}</div>
                ) : null}
              </td>
              <td>{o.prazo ?? '—'}</td>
              <td>{o.conector ? `${NOME_CONECTOR[o.conector]} (${o.servico})` : ORIGEM[o.origem]}</td>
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
