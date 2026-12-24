import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  aoMudarGateway,
  ConfigGateway,
  configGateway,
  URL_GATEWAY,
} from './gateway-config.store';

/** Erro da API Gateway, com o código e o detalhe que ela devolve. */
export class GatewayError extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string | null,
    readonly detalhe: string | null,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = 'GatewayError';
  }

  /** O Gateway responde 404 quando uma lista ou filtro não tem registros. */
  get semRegistros(): boolean {
    return this.status === 404 && this.codigo === 'RESOURCE_NOT_FOUND';
  }
}

type Token = { valor: string; vence: number };

type Opcoes = {
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  /** POST que só lê (loadRecords): pode repetir como um GET. */
  idempotente?: boolean;
  /** Resposta é arquivo (PDF), não JSON. */
  binario?: boolean;
};

/** Arquivo baixado do Gateway (DANFE, boleto). */
export type ArquivoGateway = { conteudo: Buffer; tipo: string; nome: string | null };

export type Pagina<T> = { itens: T[]; temMais: boolean };

/** Margem antes do vencimento do token (ele dura ~300 s e não tem refresh). */
const MARGEM_TOKEN_MS = 30_000;
/** O Gateway aceita 1.000 por minuto; deixa folga para outras integrações. */
export const LIMITE_POR_MINUTO = 900;
/** O Gateway corta o processamento em 2 minutos. */
const TIMEOUT_MS = 130_000;
/** Esperas ao repetir um serviço recusado por concorrência na sessão do ERP. */
const ESPERAS_CONCORRENCIA_MS = [150, 300, 600, 1000, 1500, 2500];
/** Serviços do ERP ao mesmo tempo, e quantos deles podem ser leitura pesada. */
const VAGAS = 4;
const VAGAS_FUNDO = 2;
/** O usuário da integração não tem acesso ao cadastro no ERP. */
export const SEM_PERMISSAO = /n[ãa]o autorizado/i;
/** Espera antes de repetir uma leitura que o ERP recusou. */
const ESPERA_RECUSA_MS = 500;
const ESPERAS_REPETICAO_MS = [500, 2_000];
const REPETIVEIS = new Set([429, 502, 503, 504]);

/**
 * Cliente da API Gateway REST do Sankhya.
 *
 * - OAuth2 client_credentials + `X-Token`. O token fica em cache até perto de
 *   vencer, e só um login roda por vez.
 * - 401/403 descarta o token e tenta de novo uma vez.
 * - 429 repete com espera (respeita `Retry-After`); 500, 502–504 e falha de
 *   rede repetem só em leitura, para não duplicar pedido.
 * - Até {@link LIMITE_POR_MINUTO} chamadas por minuto; acima disso espera.
 * - Lista sem registros vem como 404 `RESOURCE_NOT_FOUND`: {@link listar}
 *   devolve vazio.
 */
@Injectable()
export class GatewayClient implements OnModuleDestroy {
  private readonly logger = new Logger(GatewayClient.name);
  private token: Token | null = null;
  private loginEmAndamento: Promise<string> | null = null;
  private chamadas: number[] = [];
  private readonly pararDeOuvir: () => void;

  /** Trocável nos testes. */
  fetch: typeof globalThis.fetch = (...a) => globalThis.fetch(...a);
  /** Última chamada em andamento de cada serviço com o mesmo corpo (ver `servico`). */
  private readonly iguais = new Map<string, Promise<void>>();
  private ocupadas = 0;
  private ocupadasFundo = 0;
  private readonly esperaLoja: (() => void)[] = [];
  private readonly esperaFundo: (() => void)[] = [];
  dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  agora = () => Date.now();

  constructor() {
    this.pararDeOuvir = aoMudarGateway(() => {
      this.token = null;
      this.loginEmAndamento = null;
    });
  }

  onModuleDestroy() {
    this.pararDeOuvir();
  }

  get configurado(): boolean {
    return configGateway() !== null;
  }

  /**
   * Faz um login com credenciais que ainda não foram gravadas, sem guardar o
   * token. Usado pelo painel antes de salvar.
   */
  async testarCredenciais(cfg: ConfigGateway): Promise<void> {
    await this.pedirToken(cfg);
  }

  async get<T>(caminho: string, query?: Opcoes['query']): Promise<T> {
    return this.chamar<T>('GET', caminho, { query });
  }

  async post<T>(caminho: string, body: unknown): Promise<T> {
    return this.chamar<T>('POST', caminho, { body });
  }

  /** POST de consulta (não grava nada): repete em 5xx e falha de rede como um GET. */
  async consultar<T>(caminho: string, body: unknown): Promise<T> {
    return this.chamar<T>('POST', caminho, { body, idempotente: true });
  }

  /** GET de um arquivo (PDF). Erro do Gateway vem como {@link GatewayError}, igual ao JSON. */
  async baixar(caminho: string): Promise<ArquivoGateway> {
    return this.chamar<ArquivoGateway>('GET', caminho, { binario: true });
  }

  /**
   * Serviço do ERP pelo Gateway (`service.sbr`: loadRecords, simulador...).
   *
   * O ERP recusa ("O serviço foi cancelado por situação de concorrência") só a
   * chamada IDÊNTICA a outra que ainda roda na mesma sessão; as diferentes
   * rodam juntas. Então as idênticas vão uma depois da outra, e as demais
   * dividem {@link VAGAS} vagas. Leitura pesada (`fundo`) usa no máximo
   * {@link VAGAS_FUNDO} e só entra quando ninguém da loja espera.
   *
   * A recusa por concorrência (pode vir de outro processo com a mesma
   * integração) é repetida. Com `leitura`, qualquer outra recusa também é
   * repetida uma vez, porque pode ser passageira; depois disso a resposta
   * volta crua, com `status` '0', para quem chamou.
   */
  async servico<T extends { status?: string; statusMessage?: string }>(
    caminho: string,
    body: unknown,
    { fundo = false, leitura = false }: { fundo?: boolean; leitura?: boolean } = {},
  ): Promise<T> {
    const chave = `${caminho}\n${JSON.stringify(body)}`;
    const anterior = this.iguais.get(chave);
    let liberar!: () => void;
    const minha = new Promise<void>((r) => (liberar = r));
    this.iguais.set(chave, minha);
    await anterior;
    try {
      let concorrencias = 0;
      let repetiu = false;
      for (;;) {
        await this.ocuparVaga(fundo);
        let r: T;
        try {
          r = await this.consultar<T>(caminho, body);
        } finally {
          this.soltarVaga(fundo);
        }
        if (r?.status === '1') return r;
        if (/concorr[êe]ncia/i.test(r?.statusMessage ?? '')) {
          if (concorrencias >= ESPERAS_CONCORRENCIA_MS.length) return r;
          await this.dormir(ESPERAS_CONCORRENCIA_MS[concorrencias++] + Math.floor(Math.random() * 100));
          continue;
        }
        // Falta de permissão não é passageira.
        if (!leitura || repetiu || SEM_PERMISSAO.test(r?.statusMessage ?? '')) return r;
        repetiu = true;
        this.logger.warn(`Leitura recusada pelo ERP; tentando de novo: ${r?.statusMessage ?? 'sem mensagem'}`);
        await this.dormir(ESPERA_RECUSA_MS);
      }
    } finally {
      liberar();
      if (this.iguais.get(chave) === minha) this.iguais.delete(chave);
    }
  }

  private temVaga(fundo: boolean): boolean {
    return this.ocupadas < VAGAS && (!fundo || this.ocupadasFundo < VAGAS_FUNDO);
  }

  private async ocuparVaga(fundo: boolean): Promise<void> {
    if (!this.temVaga(fundo)) {
      // Quem solta a vaga já a passa ocupada para quem espera.
      return new Promise<void>((r) => (fundo ? this.esperaFundo : this.esperaLoja).push(r));
    }
    this.ocupadas++;
    if (fundo) this.ocupadasFundo++;
  }

  private soltarVaga(fundo: boolean): void {
    this.ocupadas--;
    if (fundo) this.ocupadasFundo--;
    for (const [fila, ehFundo] of [
      [this.esperaLoja, false],
      [this.esperaFundo, true],
    ] as const) {
      while (fila.length && this.temVaga(ehFundo)) {
        this.ocupadas++;
        if (ehFundo) this.ocupadasFundo++;
        fila.shift()!();
      }
    }
  }

  async put<T>(caminho: string, body: unknown): Promise<T> {
    return this.chamar<T>('PUT', caminho, { body });
  }

  /**
   * Uma página de uma lista. `chave` é onde a lista vem na resposta
   * (`clientes`, `produtos`, `data`...). Sem registros, devolve vazio.
   */
  async listar<T>(
    caminho: string,
    chave: string,
    query?: Opcoes['query'],
  ): Promise<Pagina<T>> {
    let r: Record<string, unknown>;
    try {
      r = await this.get<Record<string, unknown>>(caminho, query);
    } catch (e) {
      if (e instanceof GatewayError && e.semRegistros) return { itens: [], temMais: false };
      throw e;
    }
    const lista = r?.[chave];
    // Com um único registro o Gateway devolve um objeto em vez de lista.
    const itens = Array.isArray(lista)
      ? (lista as T[])
      : lista && typeof lista === 'object'
        ? [lista as T]
        : [];
    const pag = r?.pagination as { hasMore?: unknown } | undefined;
    const temMais = pag?.hasMore === true || pag?.hasMore === 'true';
    return { itens, temMais };
  }

  /** Percorre todas as páginas. `page` começa em 0. */
  async *paginar<T>(
    caminho: string,
    chave: string,
    query: Opcoes['query'] = {},
    limitePaginas = 10_000,
  ): AsyncGenerator<T[]> {
    for (let page = 0; page < limitePaginas; page++) {
      const { itens, temMais } = await this.listar<T>(caminho, chave, { ...query, page });
      if (itens.length) yield itens;
      if (!temMais || !itens.length) return;
    }
  }

  private async chamar<T>(
    metodo: string,
    caminho: string,
    { query, body, idempotente: consulta, binario }: Opcoes,
  ): Promise<T> {
    const cfg = configGateway();
    if (!cfg) {
      throw new GatewayError(0, 'NAO_CONFIGURADO', null, 'API Gateway do Sankhya não configurada.');
    }

    const url = new URL(caminho, URL_GATEWAY[cfg.ambiente]);
    for (const [k, v] of Object.entries(query ?? {})) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    }

    // POST e PUT podem ter sido processados mesmo sem resposta: repetir
    // duplicaria o pedido. Neles só 429 (recusado antes de processar) repete.
    const idempotente = metodo === 'GET' || consulta === true;
    let renovou = false;
    for (let tentativa = 0; ; tentativa++) {
      const token = await this.tokenValido(cfg);
      await this.respeitarLimite();

      let res: Response;
      try {
        res = await this.fetch(url, {
          method: metodo,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: binario ? 'application/pdf, application/octet-stream, application/json' : 'application/json',
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (e) {
        if (idempotente && tentativa < ESPERAS_REPETICAO_MS.length) {
          await this.dormir(ESPERAS_REPETICAO_MS[tentativa]);
          continue;
        }
        throw new GatewayError(0, 'SEM_RESPOSTA', null, `Gateway não respondeu: ${(e as Error).message}`);
      }

      if ((res.status === 401 || res.status === 403) && !renovou) {
        renovou = true;
        this.token = null;
        continue;
      }

      const repete = res.status === 429 || (idempotente && (res.status === 500 || REPETIVEIS.has(res.status)));
      if (repete && tentativa < ESPERAS_REPETICAO_MS.length) {
        const retryAfter = Number(res.headers.get('retry-after'));
        await this.dormir(
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 60_000)
            : ESPERAS_REPETICAO_MS[tentativa],
        );
        continue;
      }

      if (binario && res.ok) {
        const disposicao = res.headers.get('content-disposition') ?? '';
        return {
          conteudo: Buffer.from(await res.arrayBuffer()),
          tipo: res.headers.get('content-type')?.split(';')[0] ?? 'application/octet-stream',
          nome: /filename="?([^";]+)"?/.exec(disposicao)?.[1] ?? null,
        } as T;
      }

      const texto = await res.text();
      let dados: unknown = null;
      try {
        dados = texto ? JSON.parse(texto) : null;
      } catch {
        dados = null;
      }

      if (!res.ok) throw erroDaResposta(res.status, dados, texto);
      return dados as T;
    }
  }

  private async tokenValido(cfg: ConfigGateway): Promise<string> {
    if (this.token && this.token.vence > this.agora()) return this.token.valor;
    if (!this.loginEmAndamento) {
      this.loginEmAndamento = this.pedirToken(cfg)
        .then((t) => {
          // A configuração pode ter mudado durante o login.
          if (configGateway() === cfg) this.token = t;
          return t.valor;
        })
        .finally(() => {
          this.loginEmAndamento = null;
        });
    }
    return this.loginEmAndamento;
  }

  private async pedirToken(cfg: ConfigGateway): Promise<Token> {
    const form = new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      grant_type: 'client_credentials',
    });
    let res: Response;
    try {
      res = await this.fetch(new URL('/authenticate', URL_GATEWAY[cfg.ambiente]), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Token': cfg.xToken,
        },
        body: form.toString(),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) {
      throw new GatewayError(0, 'SEM_RESPOSTA', null, `Gateway não respondeu: ${(e as Error).message}`);
    }
    const texto = await res.text();
    let dados: { access_token?: string; expires_in?: number } | null = null;
    try {
      dados = JSON.parse(texto);
    } catch {
      dados = null;
    }
    if (!res.ok || !dados?.access_token) {
      this.logger.warn(`Login no Gateway recusado (HTTP ${res.status}).`);
      throw erroDaResposta(res.status, dados, texto, 'O Gateway recusou as credenciais');
    }
    const segundos = Number(dados.expires_in) > 0 ? Number(dados.expires_in) : 300;
    return {
      valor: dados.access_token,
      vence: this.agora() + Math.max(segundos * 1000 - MARGEM_TOKEN_MS, 10_000),
    };
  }

  private async respeitarLimite() {
    for (;;) {
      const agora = this.agora();
      this.chamadas = this.chamadas.filter((t) => t > agora - 60_000);
      if (this.chamadas.length < LIMITE_POR_MINUTO) {
        this.chamadas.push(agora);
        return;
      }
      await this.dormir(this.chamadas[0] + 60_000 - agora);
    }
  }
}

/** Lê os formatos de erro que o Gateway usa e monta uma mensagem legível. */
function erroDaResposta(
  status: number,
  dados: unknown,
  texto: string,
  prefixo = 'Erro na API Gateway',
): GatewayError {
  const d = (dados ?? {}) as Record<string, any>;
  const e = typeof d.error === 'object' && d.error ? d.error : d.mensagem ?? {};
  const codigo: string | null = e.code ?? e.codigo ?? (typeof d.error === 'string' ? d.error : null);
  const detalhe: string | null = e.details ?? e.descricao ?? e.message ?? d.error_description ?? null;
  const resumo = detalhe ?? (texto ? texto.slice(0, 200) : `HTTP ${status}`);
  return new GatewayError(status, codigo, detalhe, `${prefixo}: ${resumo}`);
}
