import { useEffect, useState } from 'react';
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
  getSmtpConfig,
  saveSmtpConfig,
  testSmtp,
  getSmtpOrdem,
  getBloqueioEmail,
  saveBloqueioEmail,
  saveSmtpOrdem,
  type ServidorSmtp,
  getAppVersaoConfig,
  saveAppVersaoConfig,
  getGoogleGeocodingConfig,
  saveGoogleGeocodingConfig,
  getUsoGeocoding,
  getMercadoPagoConfig,
  saveMercadoPagoConfig,
  mercadoPagoWebhookUrl,
  type SalvarMercadoPago,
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
  const [aba, setAba] = useState<
    'vitrine' | 'agente' | 'email' | 'app' | 'google' | 'mercadopago'
  >('vitrine');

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

      <div className="admin-layout">
      <nav className="tabs" aria-label="Seções">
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
        <button
          type="button"
          className={aba === 'email' ? 'tab active' : 'tab'}
          onClick={() => setAba('email')}
        >
          E-mail
        </button>
        <button
          type="button"
          className={aba === 'app' ? 'tab active' : 'tab'}
          onClick={() => setAba('app')}
        >
          App
        </button>
        <button
          type="button"
          className={aba === 'google' ? 'tab active' : 'tab'}
          onClick={() => setAba('google')}
        >
          Google
        </button>
        <button
          type="button"
          className={aba === 'mercadopago' ? 'tab active' : 'tab'}
          onClick={() => setAba('mercadopago')}
        >
          Mercado Pago
        </button>
      </nav>

      <div className="admin-content">
      {aba === 'agente' ? <CartaoAgente /> : null}
      {aba === 'email' ? (
        <>
          <CartaoOrdemSmtp />
          <CartaoBloqueioEmail />
          <CartaoSmtp servidor="principal" />
          <CartaoSmtp servidor="reserva" />
        </>
      ) : null}
      {aba === 'app' ? <CartaoAppVersao /> : null}
      {aba === 'google' ? <CartaoGoogleGeocoding /> : null}
      {aba === 'mercadopago' ? <CartaoMercadoPago /> : null}
      {aba === 'vitrine' ? (
        <>

      {erro ? (
        <p className="card" style={{ color: '#E0343C' }}>
          {erro}
        </p>
      ) : null}

      {settings.isLoading ? <p className="muted">Carregando…</p> : null}

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Imagens</h2>
        <p className="muted">
          PNG, SVG, WebP, JPEG ou ICO, até 2 MB. Prefira fundo transparente. A
          imagem sobe assim que é escolhida.
        </p>

        <LinhaImagem
          titulo="Logo do cabeçalho"
          ajuda="Topo de todas as páginas do site, sobre fundo claro — escolha uma marca escura."
          fundo="claro"
          slug="logo"
          arquivo={settings.data?.logo ?? null}
          ocupado={enviar.isPending || remover.isPending}
          onEnviar={(arquivo) => enviar.mutate({ slug: 'logo', arquivo })}
          onRemover={() => remover.mutate('logo')}
          vazio="marca padrão"
        />
        <LinhaImagem
          titulo="Logo do rodapé"
          ajuda="Rodapé, sobre fundo escuro — escolha uma marca clara. Vazio, usa o do cabeçalho."
          fundo="escuro"
          slug="logo-rodape"
          arquivo={settings.data?.logo_rodape ?? null}
          ocupado={enviar.isPending || remover.isPending}
          onEnviar={(arquivo) => enviar.mutate({ slug: 'logo-rodape', arquivo })}
          onRemover={() => remover.mutate('logo-rodape')}
          vazio={settings.data?.logo ? 'usa o do cabeçalho' : 'marca padrão'}
        />
        <LinhaImagem
          titulo="Cabeçalho do orçamento"
          ajuda="Faixa no topo do Excel do agente de orçamento. Só PNG ou JPEG entram no Excel; de preferência larga e baixa (ex.: 1200 × 130)."
          fundo="claro"
          slug="cabecalho-orcamento"
          arquivo={settings.data?.cabecalho_orcamento ?? null}
          ocupado={enviar.isPending || remover.isPending}
          onEnviar={(arquivo) => enviar.mutate({ slug: 'cabecalho-orcamento', arquivo })}
          onRemover={() => remover.mutate('cabecalho-orcamento')}
          vazio="Excel sem cabeçalho"
          larga
        />
        <LinhaImagem
          titulo="Favicon"
          ajuda="Ícone da aba do navegador. Quadrado, de preferência ICO, PNG ou SVG (ex.: 64 × 64)."
          fundo="claro"
          slug="favicon"
          arquivo={settings.data?.favicon ?? null}
          ocupado={enviar.isPending || remover.isPending}
          onEnviar={(arquivo) => enviar.mutate({ slug: 'favicon', arquivo })}
          onRemover={() => remover.mutate('favicon')}
          vazio="ícone padrão"
        />
      </section>

      <CartaoTextos />
        </>
      ) : null}
      </div>
      </div>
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

const MENSAGEM_ATUALIZAR =
  'Uma nova versão do aplicativo está disponível. Por favor, atualize para continuar usando.';

/**
 * Atualização obrigatória do app de vendas.
 *
 * O app pergunta ao abrir e ao voltar do segundo plano. Versão instalada abaixo
 * da mínima, com "Forçar" ligado, cobre o app com o aviso e o botão da loja.
 * Versão mínima vazia desliga.
 */
function CartaoAppVersao() {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    versao_minima: '',
    versao_atual: '',
    loja_url: '',
    mensagem: '',
    forcar: true,
  });
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const config = useQuery({ queryKey: ['app-versao'], queryFn: getAppVersaoConfig });

  useEffect(() => {
    const d = config.data;
    if (!d) return;
    setForm({
      versao_minima: d.versao_minima ?? '',
      versao_atual: d.versao_atual ?? '',
      loja_url: d.loja_url ?? '',
      mensagem: d.mensagem ?? '',
      forcar: d.versao_minima ? d.forcar : true,
    });
  }, [config.data]);

  const salvar = useMutation({
    mutationFn: () =>
      saveAppVersaoConfig({
        versao_minima: form.versao_minima.trim(),
        versao_atual: form.versao_atual.trim(),
        loja_url: form.loja_url.trim(),
        mensagem: form.mensagem.trim(),
        forcar: form.forcar,
      }),
    onSuccess: () => {
      setErro(null);
      setAviso('Salvo.');
      qc.invalidateQueries({ queryKey: ['app-versao'] });
    },
    onError: (e: unknown) => {
      setAviso(null);
      setErro(apiErrorMessage(e, 'Não foi possível salvar'));
    },
  });

  const mudar = (campo: 'versao_minima' | 'versao_atual' | 'loja_url' | 'mensagem') =>
    (e: { target: { value: string } }) => {
      setForm((f) => ({ ...f, [campo]: e.target.value }));
      setAviso(null);
    };

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        salvar.mutate();
      }}
    >
      <h2 style={{ marginTop: 0 }}>Atualização do app</h2>
      <p className="muted">
        Quem estiver com versão abaixo da mínima precisa atualizar. Com
        &quot;Forçar atualização&quot; ligado, o app fica bloqueado até a pessoa
        atualizar pela loja. Versão mínima vazia desliga.
      </p>

      <div className="form-grid">
        <label>
          Versão mínima obrigatória
          <input value={form.versao_minima} placeholder="1.2.0" onChange={mudar('versao_minima')} />
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>
            Ex.: 1.2.0 — quem tem 1.1.0 precisa atualizar.
          </small>
        </label>
        <label>
          Versão atual na loja
          <input value={form.versao_atual} placeholder="1.3.0" onChange={mudar('versao_atual')} />
        </label>
        <label style={{ gridColumn: '1 / -1' }}>
          Link da loja (Google Play)
          <input
            value={form.loja_url}
            placeholder="https://play.google.com/store/apps/details?id=…"
            onChange={mudar('loja_url')}
          />
        </label>
        <label style={{ gridColumn: '1 / -1' }}>
          Mensagem
          <textarea
            rows={3}
            value={form.mensagem}
            placeholder={MENSAGEM_ATUALIZAR}
            onChange={mudar('mensagem')}
          />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            checked={form.forcar}
            onChange={(e) => {
              setForm((f) => ({ ...f, forcar: e.target.checked }));
              setAviso(null);
            }}
          />
          Forçar atualização (bloqueia o app)
        </label>
      </div>

      {erro ? <p style={{ color: '#E0343C' }}>{erro}</p> : null}
      {aviso ? <p style={{ color: '#1E8E3E' }}>{aviso}</p> : null}

      <div className="form-actions" style={{ marginTop: 16 }}>
        <button type="submit" className="btn btn-primary" disabled={salvar.isPending}>
          {salvar.isPending ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
    </form>
  );
}

/**
 * Chave da Google Geocoding API: acha a coordenada do cliente pelo endereço
 * quando o cadastro do ERP não tem, para o check-in medir a distância.
 *
 * A chave nunca volta do servidor (só o final). Ao salvar, a API faz uma
 * consulta de teste e recusa chave sem faturamento ou sem a API ativada.
 */
function CartaoGoogleGeocoding() {
  const qc = useQueryClient();
  const [chave, setChave] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const config = useQuery({ queryKey: ['google-geocoding'], queryFn: getGoogleGeocodingConfig });
  const uso = useQuery({ queryKey: ['uso-geocoding'], queryFn: getUsoGeocoding });

  const salvar = useMutation({
    mutationFn: (valor: string) => saveGoogleGeocodingConfig(valor),
    onSuccess: (_d, valor) => {
      setErro(null);
      setAviso(valor ? 'Chave validada no Google e salva.' : 'Chave do painel removida.');
      setChave('');
      qc.invalidateQueries({ queryKey: ['google-geocoding'] });
      qc.invalidateQueries({ queryKey: ['uso-geocoding'] });
    },
    onError: (e: unknown) => {
      setAviso(null);
      setErro(apiErrorMessage(e, 'Não foi possível salvar a chave'));
    },
  });

  const d = config.data;
  const u = uso.data;
  const fmt = (n: number) => n.toLocaleString('pt-BR');

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        if (chave.trim()) salvar.mutate(chave.trim());
      }}
    >
      <h2 style={{ marginTop: 0 }}>Google Geocoding (check-in)</h2>
      <p className="muted">
        Acha o ponto do cliente pelo endereço quando o cadastro do ERP não tem coordenada.{' '}
        {d?.origem === 'painel'
          ? `Valendo a chave salva aqui (final …${d.final}).`
          : d?.origem === 'env'
            ? `Valendo a chave do .env (final …${d.final}). Salve outra abaixo para trocar.`
            : 'Sem chave: o check-in compara com o centro do CEP (APIBrasil), com erro de ~1 km.'}
      </p>

      {u?.configurado ? (
        <p>
          Uso em {u.mes}: <strong>{fmt(u.usadas)}</strong> de {fmt(u.cota)} consultas grátis (
          {fmt(u.percentual)}%).
        </p>
      ) : null}

      <div className="form-grid">
        <label>
          Chave da API
          <input
            type="password"
            autoComplete="off"
            value={chave}
            placeholder={d?.configurada ? 'Configurada. Cole outra para trocar.' : 'AIza…'}
            onChange={(e) => {
              setChave(e.target.value);
              setAviso(null);
            }}
          />
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>
            Precisa da Geocoding API ativada e de faturamento no projeto do Google Cloud.
          </small>
        </label>
      </div>

      {erro ? <p style={{ color: '#E0343C' }}>{erro}</p> : null}
      {aviso ? <p style={{ color: '#1E8E3E' }}>{aviso}</p> : null}

      <div className="form-actions" style={{ marginTop: 16 }}>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={salvar.isPending || !chave.trim()}
        >
          {salvar.isPending ? 'Validando…' : 'Validar e salvar'}
        </button>
        {d?.origem === 'painel' ? (
          <button
            type="button"
            className="btn"
            disabled={salvar.isPending}
            onClick={() => salvar.mutate('')}
          >
            Remover chave
          </button>
        ) : null}
      </div>
    </form>
  );
}

function parseCodtipvenda(valor: string): number | null {
  const limpo = valor.trim();
  if (!limpo) return null;
  const n = Number(limpo);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

function textoSecretoStatus(
  configurado: boolean | undefined,
  final: string | null | undefined,
  origem: 'painel' | 'env' | null | undefined,
): string {
  if (!configurado) return 'Não configurado.';
  const sufixo = final ? ` (${final})` : '';
  if (origem === 'env') return `Configurado via .env${sufixo}. Digite para sobrescrever.`;
  return `Configurado${sufixo}. Digite para trocar.`;
}

/**
 * Pagamento online na loja via Mercado Pago (cartão, Pix e boleto).
 *
 * Segue o mesmo padrão de segredos do SMTP e do agente: Access Token e segredo
 * do webhook nunca voltam em claro do servidor (apenas indicador e últimos 4
 * caracteres); salvar com o campo secreto vazio mantém o valor já gravado.
 */
function CartaoMercadoPago() {
  const qc = useQueryClient();
  const [accessToken, setAccessToken] = useState('');
  const [publicKey, setPublicKey] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [codtipvendaCartao, setCodtipvendaCartao] = useState('');
  const [codtipvendaPix, setCodtipvendaPix] = useState('');
  const [codtipvendaBoleto, setCodtipvendaBoleto] = useState('');
  const [copiadoUrl, setCopiadoUrl] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const config = useQuery({
    queryKey: ['mercadopago-config'],
    queryFn: getMercadoPagoConfig,
  });

  useEffect(() => {
    const d = config.data;
    if (!d) return;
    setPublicKey(d.public_key ?? '');
    setCodtipvendaCartao(d.codtipvenda_cartao != null ? String(d.codtipvenda_cartao) : '');
    setCodtipvendaPix(d.codtipvenda_pix != null ? String(d.codtipvenda_pix) : '');
    setCodtipvendaBoleto(d.codtipvenda_boleto != null ? String(d.codtipvenda_boleto) : '');
  }, [config.data]);

  const salvar = useMutation({
    mutationFn: (payload: SalvarMercadoPago) => saveMercadoPagoConfig(payload),
    onSuccess: (_data, payload) => {
      setErro(null);
      if (payload.limpar_access_token) {
        setAviso('Access Token removido do painel.');
      } else if (payload.limpar_webhook_secret) {
        setAviso('Segredo do webhook removido do painel.');
      } else {
        setAviso('Configurações do Mercado Pago salvas.');
      }
      setAccessToken('');
      setWebhookSecret('');
      qc.invalidateQueries({ queryKey: ['mercadopago-config'] });
    },
    onError: (e: unknown) => {
      setAviso(null);
      setErro(apiErrorMessage(e, 'Não foi possível salvar as configurações do Mercado Pago'));
    },
  });

  const d = config.data;
  const webhookUrl = mercadoPagoWebhookUrl();

  function enviarFormulario() {
    setErro(null);
    setAviso(null);

    const camposCod: Array<[string, string]> = [
      ['Cartão', codtipvendaCartao],
      ['Pix', codtipvendaPix],
      ['Boleto', codtipvendaBoleto],
    ];
    for (const [nome, bruto] of camposCod) {
      if (bruto.trim() && parseCodtipvenda(bruto) === null) {
        setErro(`CODTIPVENDA de ${nome} deve ser um número inteiro positivo.`);
        return;
      }
    }

    const payload: SalvarMercadoPago = {
      public_key: publicKey.trim() || null,
      codtipvenda_cartao: parseCodtipvenda(codtipvendaCartao),
      codtipvenda_pix: parseCodtipvenda(codtipvendaPix),
      codtipvenda_boleto: parseCodtipvenda(codtipvendaBoleto),
    };
    // Segredos vazios NÃO são enviados — assim nunca apagam o valor já salvo.
    if (accessToken.trim()) {
      payload.access_token = accessToken.trim();
    }
    if (webhookSecret.trim()) {
      payload.webhook_secret = webhookSecret.trim();
    }

    salvar.mutate(payload);
  }

  async function copiarWebhookUrl() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiadoUrl(true);
      setTimeout(() => setCopiadoUrl(false), 2000);
    } catch {
      // Sem permissão de área de transferência: a URL continua visível para cópia manual.
    }
  }

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        enviarFormulario();
      }}
    >
      <h2 style={{ marginTop: 0 }}>Mercado Pago</h2>
      <p className="muted">
        Credenciais e tipos de negociação (CODTIPVENDA) para pagamento online na loja
        (apenas empresas logadas com CNPJ). Campos secretos nunca aparecem em claro;
        deixe em branco ao salvar para manter o valor atual.
      </p>

      {config.isLoading ? <p className="muted">Carregando configurações…</p> : null}
      {config.isError ? (
        <p style={{ color: '#E0343C' }}>
          {apiErrorMessage(config.error, 'Não foi possível carregar as configurações do Mercado Pago')}
        </p>
      ) : null}

      <div className="form-grid">
        <label>
          Access Token
          <input
            type="password"
            autoComplete="new-password"
            value={accessToken}
            placeholder={textoSecretoStatus(
              d?.access_token_configurado,
              d?.access_token_final,
              d?.access_token_origem,
            )}
            onChange={(e) => {
              setAccessToken(e.target.value);
              setAviso(null);
            }}
          />
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>
            {d?.access_token_configurado
              ? `Configurado${d.access_token_final ? ` (${d.access_token_final})` : ''}. Vazio ao salvar mantém o valor atual.`
              : 'Obrigatório para gerar pagamentos na API.'}
          </small>
        </label>

        <label>
          Public Key
          <input
            type="text"
            autoComplete="off"
            value={publicKey}
            placeholder="APP_USR-…"
            onChange={(e) => {
              setPublicKey(e.target.value);
              setAviso(null);
            }}
          />
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>
            Usada na loja para montar os campos seguros do cartão (Secure Fields).
          </small>
        </label>

        <label style={{ gridColumn: '1 / -1' }}>
          Segredo do webhook
          <input
            type="password"
            autoComplete="new-password"
            value={webhookSecret}
            placeholder={textoSecretoStatus(
              d?.webhook_secret_configurado,
              d?.webhook_secret_final,
              d?.webhook_secret_origem,
            )}
            onChange={(e) => {
              setWebhookSecret(e.target.value);
              setAviso(null);
            }}
          />
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>
            {d?.webhook_secret_configurado
              ? `Configurado${d.webhook_secret_final ? ` (${d.webhook_secret_final})` : ''}. Vazio ao salvar mantém o valor atual.`
              : 'Assinatura secreta gerada ao cadastrar o webhook no painel do Mercado Pago.'}
          </small>
        </label>
      </div>

      <h3 style={{ marginTop: 24, marginBottom: 4 }}>
        CODTIPVENDA por meio de pagamento
      </h3>
      <p className="muted" style={{ marginTop: 0 }}>
        Cada código é validado contra as negociações ativas do ERP.{' '}
        <strong>vazio = meio desligado</strong>.
      </p>

      <div className="form-grid">
        <label>
          CODTIPVENDA — Cartão
          <input
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={codtipvendaCartao}
            placeholder="vazio = meio desligado"
            onChange={(e) => {
              setCodtipvendaCartao(e.target.value);
              setAviso(null);
            }}
          />
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>
            vazio = meio desligado
            {d ? ` · ${d.meios_disponiveis.cartao ? 'Ativo na loja' : 'Desligado'}` : ''}
          </small>
        </label>

        <label>
          CODTIPVENDA — Pix
          <input
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={codtipvendaPix}
            placeholder="vazio = meio desligado"
            onChange={(e) => {
              setCodtipvendaPix(e.target.value);
              setAviso(null);
            }}
          />
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>
            vazio = meio desligado
            {d ? ` · ${d.meios_disponiveis.pix ? 'Ativo na loja' : 'Desligado'}` : ''}
          </small>
        </label>

        <label>
          CODTIPVENDA — Boleto
          <input
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={codtipvendaBoleto}
            placeholder="vazio = meio desligado"
            onChange={(e) => {
              setCodtipvendaBoleto(e.target.value);
              setAviso(null);
            }}
          />
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>
            vazio = meio desligado
            {d ? ` · ${d.meios_disponiveis.boleto ? 'Ativo na loja' : 'Desligado'}` : ''}
          </small>
        </label>
      </div>

      <h3 style={{ marginTop: 24, marginBottom: 4 }}>URL do webhook</h3>
      <p className="muted" style={{ marginTop: 0 }}>
        Cadastre este endereço no painel de desenvolvedores do Mercado Pago (eventos de{' '}
        <code>payment</code>) para confirmação automática dos pedidos:
      </p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          type="text"
          readOnly
          aria-label="URL do webhook do Mercado Pago"
          value={webhookUrl}
          style={{ flex: '1 1 320px', fontFamily: 'monospace' }}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button type="button" className="btn" onClick={() => void copiarWebhookUrl()}>
          {copiadoUrl ? 'Copiado!' : 'Copiar URL'}
        </button>
      </div>

      {erro ? <p style={{ color: '#E0343C', marginTop: 12 }}>{erro}</p> : null}
      {aviso ? <p style={{ color: '#1E8E3E', marginTop: 12 }}>{aviso}</p> : null}

      <div className="form-actions" style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="submit" className="btn btn-primary" disabled={salvar.isPending}>
          {salvar.isPending ? 'Salvando…' : 'Salvar'}
        </button>
        {d?.access_token_origem === 'painel' ? (
          <button
            type="button"
            className="btn"
            disabled={salvar.isPending}
            onClick={() => salvar.mutate({ limpar_access_token: true })}
          >
            Remover Access Token do painel
          </button>
        ) : null}
        {d?.webhook_secret_origem === 'painel' ? (
          <button
            type="button"
            className="btn"
            disabled={salvar.isPending}
            onClick={() => salvar.mutate({ limpar_webhook_secret: true })}
          >
            Remover segredo do webhook do painel
          </button>
        ) : null}
      </div>
    </form>
  );
}

/**
 * Qual dos dois servidores envia primeiro. Se ele falhar ao enviar, a API
 * tenta o outro na hora.
 */
function CartaoOrdemSmtp() {
  const qc = useQueryClient();
  const ordem = useQuery({ queryKey: ['smtp-ordem'], queryFn: getSmtpOrdem });
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = useMutation({
    mutationFn: (primeiro: ServidorSmtp) => saveSmtpOrdem(primeiro),
    onSuccess: (r) => {
      setErro(null);
      setAviso(`Salvo: os e-mails saem primeiro pela ${r.primeiro === 'reserva' ? 'SendPulse' : 'Resend'}.`);
      qc.invalidateQueries({ queryKey: ['smtp-ordem'] });
    },
    onError: (e: unknown) => {
      setAviso(null);
      setErro(apiErrorMessage(e, 'Não foi possível salvar'));
    },
  });

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Servidor de envio</h2>
      <p className="muted">
        Os e-mails saem pelo servidor escolhido. Se ele recusar o envio, a API tenta o
        outro na hora. Atraso depois de aceito (ex.: "Delivery Delayed" no Hotmail) não
        conta como falha.
      </p>
      <div className="form-grid">
        <label>
          Enviar primeiro por
          <select
            value={ordem.data?.primeiro ?? 'principal'}
            disabled={!ordem.data || salvar.isPending}
            onChange={(e) => salvar.mutate(e.target.value as ServidorSmtp)}
          >
            <option value="principal">Resend</option>
            <option value="reserva">SendPulse</option>
          </select>
        </label>
      </div>
      {erro ? <p style={{ color: '#E0343C' }}>{erro}</p> : null}
      {aviso ? <p style={{ color: '#1E8E3E' }}>{aviso}</p> : null}
    </div>
  );
}

/**
 * Impede vários códigos seguidos para o mesmo e-mail. Com ele ligado, quem
 * pede de novo antes do intervalo recebe aviso para conferir a caixa.
 */
function CartaoBloqueioEmail() {
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ['email-bloqueio'], queryFn: getBloqueioEmail });
  const [ativo, setAtivo] = useState(false);
  const [minutos, setMinutos] = useState('10');
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!config.data) return;
    setAtivo(config.data.ativo);
    setMinutos(String(config.data.minutos));
  }, [config.data]);

  const salvar = useMutation({
    mutationFn: () => saveBloqueioEmail({ ativo, minutos: Number(minutos) || 10 }),
    onSuccess: () => {
      setErro(null);
      setAviso('Salvo.');
      qc.invalidateQueries({ queryKey: ['email-bloqueio'] });
    },
    onError: (e: unknown) => {
      setAviso(null);
      setErro(apiErrorMessage(e, 'Não foi possível salvar'));
    },
  });

  return (
    <form
      className="card"
      style={{ marginTop: 16 }}
      onSubmit={(e) => {
        e.preventDefault();
        salvar.mutate();
      }}
    >
      <h2 style={{ marginTop: 0 }}>Bloquear envios seguidos</h2>
      <p className="muted">
        Com o bloqueio ligado, o mesmo e-mail só recebe outro código (verificação ou troca
        de senha) depois do intervalo. Quem pedir antes vê o aviso para conferir a caixa de
        entrada e o spam.
      </p>
      <div className="form-grid">
        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            checked={ativo}
            onChange={(e) => {
              setAtivo(e.target.checked);
              setAviso(null);
            }}
          />
          Bloquear envios seguidos
        </label>
        <label>
          Intervalo (minutos)
          <input
            type="number"
            min={1}
            max={1440}
            value={minutos}
            disabled={!ativo}
            onChange={(e) => {
              setMinutos(e.target.value);
              setAviso(null);
            }}
          />
        </label>
      </div>
      {erro ? <p style={{ color: '#E0343C' }}>{erro}</p> : null}
      {aviso ? <p style={{ color: '#1E8E3E' }}>{aviso}</p> : null}
      <div className="form-actions" style={{ marginTop: 16 }}>
        <button type="submit" className="btn btn-primary" disabled={salvar.isPending}>
          {salvar.isPending ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
    </form>
  );
}

/**
 * Servidor de e-mail (SMTP) dos códigos de verificação e de troca de senha.
 *
 * A senha nunca volta do servidor; campo vazio ao salvar mantém a atual.
 * Servidor em branco desliga o do painel e volta a valer o `.env`.
 */
function CartaoSmtp({ servidor }: { servidor: ServidorSmtp }) {
  const qc = useQueryClient();
  const reserva = servidor === 'reserva';
  const chave = ['smtp-config', servidor];
  const [form, setForm] = useState({
    // A reserva já vem com o servidor da SendPulse.
    host: reserva ? 'smtp-pulse.com' : '',
    porta: '465',
    usuario: '',
    senha: '',
    remetente_email: '',
    remetente_nome: '',
  });
  const [teste, setTeste] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const config = useQuery({ queryKey: chave, queryFn: () => getSmtpConfig(servidor) });

  useEffect(() => {
    const d = config.data;
    if (!d || d.origem !== 'painel') return;
    setForm({
      host: d.host ?? '',
      porta: String(d.porta),
      usuario: d.usuario ?? '',
      senha: '',
      remetente_email: d.remetente_email ?? '',
      remetente_nome: d.remetente_nome ?? '',
    });
  }, [config.data]);

  const salvar = useMutation({
    mutationFn: () =>
      saveSmtpConfig({
        host: form.host.trim(),
        porta: form.porta ? Number(form.porta) : undefined,
        usuario: form.usuario.trim(),
        senha: form.senha.trim() || undefined,
        remetente_email: form.remetente_email.trim(),
        remetente_nome: form.remetente_nome.trim(),
      }, servidor),
    onSuccess: () => {
      setErro(null);
      setAviso('Salvo.');
      setForm((f) => ({ ...f, senha: '' }));
      qc.invalidateQueries({ queryKey: chave });
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível salvar')),
  });

  const testar = useMutation({
    mutationFn: () => testSmtp(teste.trim(), servidor),
    onSuccess: () => {
      setErro(null);
      setAviso(`E-mail de teste enviado para ${teste.trim()}.`);
    },
    onError: (e: unknown) => {
      setAviso(null);
      setErro(apiErrorMessage(e, 'Não foi possível enviar o teste'));
    },
  });

  const d = config.data;
  const mudar = (campo: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [campo]: e.target.value }));
    setAviso(null);
  };

  return (
    <form
      className="card"
      style={{ marginTop: 16 }}
      onSubmit={(e) => {
        e.preventDefault();
        salvar.mutate();
      }}
    >
      <h2 style={{ marginTop: 0 }}>
        {reserva ? 'SendPulse (SMTP)' : 'Resend (SMTP)'}
      </h2>
      {reserva ? (
        <p className="muted">
          {d?.origem === 'painel' ? 'Configurado.' : 'Não configurado.'}{' '}
          Na SendPulse, em SMTP → Configurações: o usuário é o login da conta e a
          senha é a senha SMTP (não a da conta). O remetente precisa estar
          verificado lá.
        </p>
      ) : (
        <p className="muted">
          Usado nos códigos de verificação e de troca de senha.{' '}
          {d?.origem === 'painel'
            ? 'Valendo a configuração abaixo.'
            : d?.origem === 'env'
              ? `Hoje vale o servidor do .env (${d.host}). Preencha abaixo para usar outro.`
              : 'Nenhum servidor configurado: os e-mails não estão saindo.'}
        </p>
      )}

      <div className="form-grid">
        <label>
          Servidor
          <input
            value={form.host}
            placeholder={reserva ? 'smtp-pulse.com' : 'smtp.exemplo.com.br'}
            onChange={mudar('host')}
          />
        </label>
        <label>
          Porta
          <input
            type="number"
            min={1}
            max={65535}
            value={form.porta}
            onChange={mudar('porta')}
          />
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>
            465 = SSL; 587 = STARTTLS.
          </small>
        </label>
        <label>
          Usuário
          <input autoComplete="off" value={form.usuario} onChange={mudar('usuario')} />
        </label>
        <label>
          Senha
          <input
            type="password"
            autoComplete="new-password"
            value={form.senha}
            placeholder={
              d?.origem === 'painel' && d.senha_configurada
                ? 'Configurada. Digite para trocar.'
                : ''
            }
            onChange={mudar('senha')}
          />
        </label>
        <label>
          E-mail do remetente
          <input
            type="email"
            value={form.remetente_email}
            placeholder="Vazio usa o usuário"
            onChange={mudar('remetente_email')}
          />
        </label>
        <label>
          Nome do remetente
          <input
            value={form.remetente_nome}
            placeholder="Social Distribuidora"
            onChange={mudar('remetente_nome')}
          />
        </label>
      </div>

      {erro ? <p style={{ color: '#E0343C' }}>{erro}</p> : null}
      {aviso ? <p style={{ color: '#1E8E3E' }}>{aviso}</p> : null}

      <div className="form-actions" style={{ marginTop: 16 }}>
        <button type="submit" className="btn btn-primary" disabled={salvar.isPending}>
          {salvar.isPending ? 'Salvando…' : 'Salvar'}
        </button>
      </div>

      <h2 style={{ marginTop: 24 }}>Testar envio</h2>
      <p className="muted">
        Salve antes; o teste usa a configuração gravada e sai só por este servidor.
      </p>
      <div className="form-grid">
        <label>
          Enviar para
          <input
            type="email"
            value={teste}
            placeholder="voce@empresa.com.br"
            onChange={(e) => setTeste(e.target.value)}
          />
        </label>
      </div>
      <div className="form-actions" style={{ marginTop: 16 }}>
        <button
          type="button"
          className="btn"
          disabled={testar.isPending || !teste.trim()}
          onClick={() => testar.mutate()}
        >
          {testar.isPending ? 'Enviando…' : 'Enviar teste'}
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

/**
 * Uma imagem da vitrine, no formato da tela de marca do 00board: prévia no
 * fundo onde ela vai aparecer e, ao lado, título, ajuda e as ações. Escolher
 * o arquivo já envia — não há "Salvar" separado.
 */
function LinhaImagem({
  titulo,
  ajuda,
  fundo,
  slug,
  arquivo,
  ocupado,
  onEnviar,
  onRemover,
  vazio,
  larga = false,
}: {
  titulo: string;
  ajuda: string;
  fundo: 'claro' | 'escuro';
  slug: SettingSlug;
  arquivo: ArquivoConfig;
  ocupado: boolean;
  onEnviar: (arquivo: File) => void;
  onRemover: () => void;
  vazio: string;
  /** Prévia mais larga, para faixa (o cabeçalho do Excel). */
  larga?: boolean;
}) {
  const base = (http.defaults.baseURL ?? '').replace(/\/$/, '');
  // Montado a partir do slug, e não do `url` da API: aquele campo é o
  // caminho do proxy do front, que não é o mesmo deste painel.
  // O `v` evita o browser continuar mostrando a imagem antiga depois da troca.
  const src = arquivo ? `${base}/settings/${slug}?v=${arquivo.versao}` : null;

  return (
    <div className="imagem-linha">
      <div
        className={`imagem-previa imagem-previa-${fundo}${larga ? ' imagem-previa-larga' : ''}`}
      >
        {src ? <img src={src} alt={titulo} /> : <span>{vazio}</span>}
      </div>
      <div className="imagem-acoes">
        <strong>{titulo}</strong>
        <small>{ajuda}</small>
        <div className="imagem-botoes">
          <label className={`btn${ocupado ? ' is-disabled' : ''}`}>
            {arquivo ? 'Trocar' : 'Enviar'}
            <input
              type="file"
              accept="image/png,image/svg+xml,image/webp,image/jpeg,.ico"
              disabled={ocupado}
              onChange={(e) => {
                const escolhido = e.target.files?.[0];
                if (escolhido) onEnviar(escolhido);
                e.target.value = '';
              }}
            />
          </label>
          {arquivo ? (
            <button
              type="button"
              className="btn btn-danger"
              disabled={ocupado}
              onClick={() => {
                if (confirm(`Remover ${titulo.toLowerCase()}?`)) onRemover();
              }}
            >
              Remover
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
