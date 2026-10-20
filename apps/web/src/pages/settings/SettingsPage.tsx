import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  apiErrorMessage,
  getSettings,
  http,
  removeSettingFile,
  uploadSettingFile,
  type ArquivoConfig,
  getSettingsTexts,
  saveSettingsTexts,
  getAgenteConfig,
  getAgenteModelos,
  saveAgenteConfig,
  type SettingSlug,
  type SettingTexto,
} from '../../lib/api';

/**
 * Configurações da vitrine.
 *
 * Dois logos separados porque o cabeçalho é claro e o rodapé é `#15181D`: uma
 * marca escura some no rodapé e uma clara some no cabeçalho. Quem tem só uma
 * arte sobe a do cabeçalho e o rodapé herda; quem tem versão clara sobe as
 * duas.
 *
 * A tabela é chave/valor, então o próximo ajuste (cor, telefone) entra aqui
 * sem migration nova.
 */
export default function SettingsPage() {
  const qc = useQueryClient();
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<'vitrine' | 'agente'>('vitrine');

  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings });

  function recarregar() {
    setErro(null);
    qc.invalidateQueries({ queryKey: ['settings'] });
  }

  const enviar = useMutation({
    mutationFn: ({ slug, arquivo }: { slug: SettingSlug; arquivo: File }) =>
      uploadSettingFile(slug, arquivo),
    onSuccess: recarregar,
    onError: (e: unknown) =>
      setErro(apiErrorMessage(e, 'Não foi possível enviar o arquivo')),
  });

  const remover = useMutation({
    mutationFn: (slug: SettingSlug) => removeSettingFile(slug),
    onSuccess: recarregar,
    onError: (e: unknown) =>
      setErro(apiErrorMessage(e, 'Não foi possível remover o arquivo')),
  });

  return (
    <div className="page">
      <header className="page-header row">
        <div>
          <h1>Configurações</h1>
          <p className="muted">Ajustes que valem para a vitrine inteira</p>
        </div>
      </header>

      <div className="tabs">
        <button
          type="button"
          className={aba === 'vitrine' ? 'tab active' : 'tab'}
          onClick={() => setAba('vitrine')}
        >
          Vitrine
        </button>
        <button
          type="button"
          className={aba === 'agente' ? 'tab active' : 'tab'}
          onClick={() => setAba('agente')}
        >
          Agente IA
        </button>
      </div>

      {aba === 'agente' ? <CartaoAgente /> : null}
      {aba === 'vitrine' ? (
        <>

      {erro ? (
        <p className="card" style={{ color: '#E0343C' }}>
          {erro}
        </p>
      ) : null}

      {settings.isLoading ? <p className="muted">Carregando…</p> : null}

      <CartaoLogo
        titulo="Logo do cabeçalho"
        descricao="Aparece no topo de todas as páginas do front, sobre fundo claro."
        fundo="claro"
        arquivo={settings.data?.logo ?? null}
        enviando={enviar.isPending}
        removendo={remover.isPending}
        slug="logo"
        onEnviar={(arquivo) => enviar.mutate({ slug: 'logo', arquivo })}
        onRemover={() => remover.mutate('logo')}
        vazio="Usando a marca padrão do layout"
      />

      <CartaoLogo
        titulo="Logo do rodapé"
        descricao="Aparece no rodapé, sobre fundo escuro. Deixe vazio para usar o mesmo do cabeçalho."
        fundo="escuro"
        arquivo={settings.data?.logo_rodape ?? null}
        enviando={enviar.isPending}
        removendo={remover.isPending}
        slug="logo-rodape"
        onEnviar={(arquivo) => enviar.mutate({ slug: 'logo-rodape', arquivo })}
        onRemover={() => remover.mutate('logo-rodape')}
        vazio={
          settings.data?.logo
            ? 'Herdando o logo do cabeçalho'
            : 'Usando a marca padrão do layout'
        }
      />

      <CartaoLogo
        titulo="Cabeçalho do orçamento"
        descricao="Faixa no topo do Excel que o vendedor exporta no agente de orçamento. Use PNG ou JPEG, de preferência larga e baixa (ex.: 1200 × 130)."
        fundo="claro"
        arquivo={settings.data?.cabecalho_orcamento ?? null}
        enviando={enviar.isPending}
        removendo={remover.isPending}
        slug="cabecalho-orcamento"
        onEnviar={(arquivo) => enviar.mutate({ slug: 'cabecalho-orcamento', arquivo })}
        onRemover={() => remover.mutate('cabecalho-orcamento')}
        vazio="Sem cabeçalho: o Excel sai só com a tabela"
      />

      <CartaoTextos />
        </>
      ) : null}
    </div>
  );
}

/**
 * Agente de orçamento do vendedor: chave do OpenRouter e modelo.
 *
 * A chave nunca volta do servidor — só o final, para saber qual está gravada.
 * Campo vazio ao salvar mantém a atual; só troca quem digita uma nova.
 */
function CartaoAgente() {
  const qc = useQueryClient();
  const [chave, setChave] = useState('');
  const [modelo, setModelo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);

  const config = useQuery({ queryKey: ['agente-config'], queryFn: getAgenteConfig });
  const modelos = useQuery({
    queryKey: ['agente-modelos'],
    queryFn: getAgenteModelos,
    staleTime: 60 * 60 * 1000,
  });

  useEffect(() => {
    if (config.data) setModelo(config.data.modelo ?? '');
  }, [config.data]);

  const salvar = useMutation({
    mutationFn: () => saveAgenteConfig({ chave: chave.trim() || undefined, modelo }),
    onSuccess: () => {
      setErro(null);
      setChave('');
      setSalvo(true);
      qc.invalidateQueries({ queryKey: ['agente-config'] });
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível salvar')),
  });

  const dados = config.data;

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        salvar.mutate();
      }}
    >
      <h2 style={{ marginTop: 0 }}>Agente de orçamento</h2>
      <p className="muted">
        O vendedor cola o pedido do cliente (ou anexa a planilha) e o agente
        devolve cada peça com o preço. O modelo só separa os itens do texto;
        produto e preço saem da busca do catálogo.
      </p>

      <div className="form-grid">
        <label>
          Chave do OpenRouter
          <input
            type="password"
            autoComplete="off"
            value={chave}
            placeholder={
              dados?.chave_configurada
                ? `Configurada (${dados.chave_final}). Digite para trocar.`
                : 'sk-or-…'
            }
            onChange={(e) => {
              setChave(e.target.value);
              setSalvo(false);
            }}
          />
        </label>

        <label>
          Modelo
          <input
            list="agente-modelos"
            value={modelo}
            required
            placeholder="anthropic/claude-haiku-5.5"
            onChange={(e) => {
              setModelo(e.target.value);
              setSalvo(false);
            }}
          />
          <datalist id="agente-modelos">
            {modelos.data?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome}
              </option>
            ))}
          </datalist>
        </label>
      </div>

      <p className="muted" style={{ margin: '8px 0 0' }}>
        {modelos.isError
          ? 'Não foi possível listar os modelos do OpenRouter; digite o id do modelo.'
          : 'Digite para filtrar os modelos do OpenRouter. Prefira um modelo rápido e barato: a tarefa é só separar os itens.'}
      </p>

      {erro ? <p style={{ color: '#E0343C' }}>{erro}</p> : null}

      <div className="form-actions" style={{ marginTop: 16 }}>
        <button type="submit" className="btn btn-primary" disabled={salvar.isPending}>
          {salvar.isPending ? 'Salvando…' : salvo ? 'Salvo' : 'Salvar'}
        </button>
      </div>
    </form>
  );
}

/**
 * Contato e redes sociais.
 *
 * Um formulário só, com um botão só: a API grava o lote inteiro num PATCH, e
 * um botão por campo faria dez requisições para o mesmo ato.
 *
 * Campo vazio **apaga** o ajuste em vez de gravar string vazia — é assim que o
 * item some do rodapé do front. Rede sem link viraria ícone que não leva a
 * lugar nenhum.
 */
function CartaoTextos() {
  const qc = useQueryClient();
  const [valores, setValores] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);

  const textos = useQuery({
    queryKey: ['settings-textos'],
    queryFn: getSettingsTexts,
  });

  // O formulário nasce com o que está gravado; depois o estado é do usuário.
  useEffect(() => {
    if (!textos.data) return;
    const inicial: Record<string, string> = {};
    for (const c of [...textos.data.contato, ...textos.data.sociais]) {
      inicial[c.chave] = c.valor ?? '';
    }
    setValores(inicial);
  }, [textos.data]);

  const salvar = useMutation({
    mutationFn: () => saveSettingsTexts(valores),
    onSuccess: () => {
      setErro(null);
      setSalvo(true);
      setTimeout(() => setSalvo(false), 2000);
      qc.invalidateQueries({ queryKey: ['settings-textos'] });
      qc.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (e: unknown) =>
      setErro(apiErrorMessage(e, 'Não foi possível salvar')),
  });

  function campo(c: SettingTexto) {
    return (
      <label key={c.chave}>
        {c.nome}
        <input
          type={c.tipo === 'email' ? 'email' : c.tipo === 'tel' ? 'tel' : 'text'}
          maxLength={c.max ?? 500}
          value={valores[c.chave] ?? ''}
          placeholder={c.id ? `https://…/${c.id}` : ''}
          onChange={(ev) =>
            setValores((v) => ({ ...v, [c.chave]: ev.target.value }))
          }
        />
        {c.ajuda ? (
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>
            {c.ajuda}
          </small>
        ) : null}
      </label>
    );
  }

  if (textos.isLoading) {
    return (
      <section className="card">
        <p className="muted">Carregando contato e redes…</p>
      </section>
    );
  }

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        salvar.mutate();
      }}
    >
      <h2 style={{ marginTop: 0 }}>Contato</h2>
      <p className="muted">
        Aparece no rodapé do front. Campo em branco não aparece.
      </p>
      <div className="form-grid">{textos.data?.contato.map(campo)}</div>

      <h2 style={{ marginTop: 24 }}>Redes sociais</h2>
      <p className="muted">
        Só as preenchidas viram ícone no rodapé. Cole o endereço completo.
      </p>
      <div className="form-grid">{textos.data?.sociais.map(campo)}</div>

      {erro ? <p style={{ color: '#E0343C' }}>{erro}</p> : null}

      <div className="form-actions" style={{ marginTop: 16 }}>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={salvar.isPending}
        >
          {salvar.isPending ? 'Salvando…' : salvo ? 'Salvo' : 'Salvar'}
        </button>
      </div>
    </form>
  );
}

function CartaoLogo({
  titulo,
  slug,
  descricao,
  fundo,
  arquivo,
  enviando,
  removendo,
  onEnviar,
  onRemover,
  vazio,
}: {
  titulo: string;
  slug: SettingSlug;
  descricao: string;
  fundo: 'claro' | 'escuro';
  arquivo: ArquivoConfig;
  enviando: boolean;
  removendo: boolean;
  onEnviar: (arquivo: File) => void;
  onRemover: () => void;
  vazio: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const base = (http.defaults.baseURL ?? '').replace(/\/$/, '');
  // Montado a partir do slug, e não do `url` da API: aquele campo é o
  // caminho do proxy do front, que não é o mesmo deste painel.
  // O `v` evita o browser continuar mostrando o logo antigo depois da troca.
  const src = arquivo ? `${base}/settings/${slug}?v=${arquivo.versao}` : null;

  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>{titulo}</h2>
      <p className="muted">{descricao}</p>

      <div className="logo-preview-linha">
        <div
          className={`logo-preview ${
            fundo === 'claro' ? 'logo-preview-claro' : 'logo-preview-escuro'
          }`}
        >
          {src ? (
            <img src={src} alt={titulo} />
          ) : (
            <span className="muted">{vazio}</span>
          )}
        </div>

        {arquivo ? (
          <button
            type="button"
            className="btn btn-danger"
            disabled={removendo}
            onClick={() => {
              if (confirm(`Remover o ${titulo.toLowerCase()}?`)) onRemover();
            }}
          >
            Remover
          </button>
        ) : null}
      </div>

      <form
        className="toolbar"
        style={{ marginTop: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          const escolhido = ref.current?.files?.[0];
          if (!escolhido) return;
          onEnviar(escolhido);
          if (ref.current) ref.current.value = '';
        }}
      >
        <label>
          Arquivo
          <input
            ref={ref}
            type="file"
            accept="image/png,image/svg+xml,image/webp,image/jpeg"
            required
          />
        </label>
        <button type="submit" className="btn btn-primary" disabled={enviando}>
          {enviando ? 'Enviando…' : 'Salvar'}
        </button>
      </form>

      <p className="muted" style={{ margin: '8px 0 0' }}>
        PNG, SVG, WebP ou JPEG, até 2 MB. Prefira fundo transparente.
      </p>
    </section>
  );
}
