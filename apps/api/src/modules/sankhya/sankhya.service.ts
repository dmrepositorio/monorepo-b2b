import {
  BadRequestException,
  GatewayTimeoutException,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import { aoMudarConexaoErp, conexaoErp } from '../erp/erp-config.store';

/** Erros antes de o pedido chegar ao ERP (DNS/conexão recusada): seguro repetir. */
const ERROS_PRE_CONEXAO = new Set([
  'EAI_AGAIN',
  'EAI_FAIL',
  'ENOTFOUND',
  'ECONNREFUSED',
]);

/** Quedas transitórias de rede: seguro repetir em consultas somente leitura. */
const ERROS_REDE_LEITURA = new Set([
  ...ERROS_PRE_CONEXAO,
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
]);

/** Espera antes da única nova tentativa do login técnico em indisponibilidade. */
const ESPERA_NOVA_TENTATIVA_LOGIN_MS = 1_000;

/**
 * Esperas base (ms) antes de repetir leitura quando o ERP cancela por
 * concorrência na mesma sessão HTTP (B2B-39). Soma-se um jitter curto para
 * evitar que chamadas simultâneas repitam em sincronia.
 */
const ESPERAS_CONCORRENCIA_MS = [150, 350, 700];
const JITTER_CONCORRENCIA_MS = 100;

const MENSAGEM_ERP_INDISPONIVEL =
  'ERP temporariamente indisponível. Tente novamente em instantes.';

type SankhyaEnvelope = {
  status?: string;
  statusMessage?: string;
  responseBody?: any;
};

/** Um logradouro devolvido pelo PesquisaCepSP. */
export type CepResult = {
  codend: number;
  codbai: number;
  codcid: number;
  logradouro: string | null;
  bairro: string | null;
  cidade: string | null;
};

/**
 * Cliente do Sankhya (MGE, `service.sbr`).
 *
 * Porta o que a API antiga fazia em RequestService + SankhyaHttpService +
 * DbExplorer, com duas diferenças deliberadas:
 *
 *  - a sessão é resolvida preguiçosamente (a API antiga lia o cache no
 *    construtor e estourava TypeError em cold start);
 *  - o SQL é montado com valores já escapados aqui, em vez de interpolação
 *    crua de string vinda do request.
 *
 * O modo gateway (Bearer) não é portado: o .env da Social não define nenhuma
 * variável GATEWAY_*, então o caminho efetivo sempre foi o MGE direto.
 */
@Injectable()
export class SankhyaService {
  private readonly logger = new Logger(SankhyaService.name);
  private readonly http: AxiosInstance;

  /** Conexão em vigor: painel (Configurações → Integrações) ou `.env`. */
  private get url(): string {
    return conexaoErp().url;
  }
  private get username(): string {
    return conexaoErp().usuario;
  }
  private get password(): string {
    return conexaoErp().senha;
  }

  private session: string | null = null;

  /** Usuário do ERP com que a API grava (o CODUSU dos pedidos). */
  get usuario(): string {
    return this.username;
  }
  private pendingLogin: Promise<string> | null = null;
  /**
   * O ERP recusou o usuário técnico. Repetir a mesma senha bloqueia o usuário
   * no Sankhya, então só a reinicialização da API libera nova tentativa.
   */
  private loginTecnicoRecusado = false;
  /**
   * Consultas SQL idênticas em voo compartilham a mesma execução HTTP
   * (single-flight), reduzindo colisões de concorrência na sessão única do ERP
   * sem criar cache nem enfileirar consultas diferentes.
   */
  private readonly inFlightQueries = new Map<
    string,
    Promise<Record<string, any>[]>
  >();

  constructor() {
    this.http = axios.create({ timeout: 60_000 });
    // Conexão trocada pelo painel: a sessão antiga é de outro servidor ou
    // usuário, e a suspensão do login vale para a credencial anterior.
    aoMudarConexaoErp(() => {
      this.session = null;
      this.loginTecnicoRecusado = false;
      this.logger.log('Conexão com o ERP trocada pelo painel; sessão descartada.');
    });
  }

  /** O login técnico foi suspenso após recusa do ERP (ver `session_`). */
  get loginSuspenso(): boolean {
    return this.loginTecnicoRecusado;
  }

  /**
   * Valida usuário/senha no Sankhya e devolve o jsessionid.
   * É o que autentica o vendedor — o Sankhya é a fonte de verdade da senha.
   *
   * Separa credencial recusada de indisponibilidade porque a API antiga
   * tratava os dois casos de forma diferente: `status === '0'` virava
   * exceção 400, e qualquer outra falha virava `autorizado: false`.
   */
  async login(
    username: string,
    password: string,
    /** Outro servidor, só para testar uma conexão antes de gravá-la. */
    url: string = this.url,
  ): Promise<{
    session: string | null;
    invalidCredentials: boolean;
    /** Texto da recusa do Sankhya (status 0). */
    motivo?: string;
    /** True quando a chamada falhou por indisponibilidade (rede, timeout, HTTP). */
    indisponivel?: boolean;
  }> {
    const payload = {
      serviceName: 'MobileLoginSP.login',
      requestBody: {
        NOMUSU: { $: username },
        INTERNO: { $: password },
        KEEPCONNECTED: { $: 'S' },
      },
    };

    try {
      const data = await this.enviarHttp<SankhyaEnvelope>(
        {
          method: 'POST',
          url,
          params: { serviceName: 'MobileLoginSP.login', outputType: 'json' },
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          data: payload,
        },
        { somenteLeitura: true, operacao: 'MobileLoginSP.login' },
      );

      // status '0' = o Sankhya recusou o login. Nem sempre é senha: licença
      // esgotada, usuário bloqueado ou senha expirada também vêm como 0, e
      // sem o texto o caso some atrás de "Usuário ou senha inválidos".
      if (data?.status === '0') {
        const motivo = data.statusMessage ? this.decode(data.statusMessage) : '';
        this.logger.warn(`Login de ${username} recusado pelo Sankhya: ${motivo || '(sem mensagem)'}`);
        return { session: null, invalidCredentials: true, motivo };
      }

      const jsessionid =
        data?.status === '1' ? data?.responseBody?.jsessionid?.$ : null;

      return {
        session: jsessionid ? String(jsessionid) : null,
        invalidCredentials: false,
      };
    } catch (err) {
      this.logger.error(
        `Falha no MobileLoginSP.login: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { session: null, invalidCredentials: false, indisponivel: true };
    }
  }

  /**
   * Encerra no ERP a sessão de um usuário real, liberando a licença.
   *
   * O login do vendedor só serve para validar a senha: a sessão dele não é
   * usada para mais nada (tudo vai pelo usuário técnico), mas fica aberta
   * segurando licença até o ERP derrubar. Roda em segundo plano para não
   * atrasar o login, com novas tentativas; se todas falharem, fica o log.
   */
  liberarLicenca(session: string, usuario: string): void {
    const esperas = [0, 2_000, 10_000, 30_000];

    void (async () => {
      let ultimoErro = '';
      for (const espera of esperas) {
        if (espera) await new Promise((r) => setTimeout(r, espera));
        try {
          const envelope = await this.post('MobileLoginSP.logout', {}, session);
          if (envelope?.status === '1') return;
          ultimoErro = envelope?.statusMessage
            ? this.decode(envelope.statusMessage)
            : `status ${envelope?.status}`;
        } catch (err) {
          ultimoErro = err instanceof Error ? err.message : String(err);
        }
      }
      this.logger.error(
        `Logout de ${usuario} no ERP falhou após ${esperas.length} tentativas ` +
          `(licença pode ter ficado presa): ${ultimoErro}`,
      );
    })();
  }

  /** Sessão de serviço (usuário técnico do painel ou do .env), sob demanda. */
  private async session_(force = false): Promise<string> {
    if (this.session && !force) return this.session;
    // Vale também com `force`: várias chamadas com a sessão expirada fariam
    // logins simultâneos, e com senha errada isso já bloqueia o usuário.
    if (this.pendingLogin) return this.pendingLogin;
    if (this.loginTecnicoRecusado) {
      throw new InternalServerErrorException(
        'Não foi possível autenticar no Sankhya',
      );
    }

    const tentativa = (async () => {
      let resultado = await this.login(this.username, this.password);

      if (!resultado.session && resultado.indisponivel) {
        this.logger.warn(
          'Login técnico no Sankhya falhou por indisponibilidade; repetindo uma vez',
        );
        await new Promise((r) => setTimeout(r, ESPERA_NOVA_TENTATIVA_LOGIN_MS));
        resultado = await this.login(this.username, this.password);
      }

      if (!resultado.session) {
        if (resultado.indisponivel) {
          throw new ServiceUnavailableException(MENSAGEM_ERP_INDISPONIVEL);
        }
        // Falta de licença também vem como recusa, mas passa sozinha.
        if (
          resultado.invalidCredentials &&
          !/licen[cç]a/i.test(resultado.motivo ?? '')
        ) {
          this.loginTecnicoRecusado = true;
          this.session = null;
          this.logger.error(
            `Login técnico de ${this.username} suspenso para não bloquear o ` +
              'usuário no Sankhya. Corrija o acesso e reinicie a API.',
          );
        }
        throw new InternalServerErrorException(
          'Não foi possível autenticar no Sankhya',
        );
      }

      this.session = resultado.session;
      return resultado.session;
    })();

    this.pendingLogin = tentativa;

    try {
      return await tentativa;
    } finally {
      if (this.pendingLogin === tentativa) {
        this.pendingLogin = null;
      }
    }
  }

  /**
   * Executa SQL no Oracle do Sankhya via DbExplorerSP.executeQuery.
   *
   *  - Em sessão inválida refaz o login e repete a query uma vez — mesmo
   *    comportamento do DbExplorer antigo.
   *  - Em erro de concorrência da sessão HTTP compartilhada, repete com backoff
   *    curto + jitter mantendo a mesma sessão; persistindo, lança 503 amigável.
   *  - Chamadas idênticas em voo compartilham a mesma execução HTTP
   *    (single-flight) para reduzir colisões sem criar cache.
   */
  async query<T = Record<string, any>>(sql: string): Promise<T[]> {
    let execucao = this.inFlightQueries.get(sql);
    if (!execucao) {
      execucao = (async () => {
        try {
          return await this.executarQuery(sql);
        } finally {
          if (this.inFlightQueries.get(sql) === execucao) {
            this.inFlightQueries.delete(sql);
          }
        }
      })();
      this.inFlightQueries.set(sql, execucao);
    }

    const rows = await execucao;
    return rows.map((row) => ({ ...row }) as T);
  }

  private async executarQuery(sql: string): Promise<Record<string, any>[]> {
    const envelope = await this.executarLeitura(
      'DbExplorerSP.executeQuery',
      (token) => this.executeQuery(sql, token),
    );

    if (envelope?.status !== '1') {
      const message = envelope?.statusMessage
        ? this.decode(envelope.statusMessage)
        : 'Erro desconhecido no Sankhya';

      if (this.isConcurrencyError(envelope)) {
        this.logger.error(
          `DbExplorerSP.executeQuery falhou por concorrência após ` +
            `${ESPERAS_CONCORRENCIA_MS.length + 1} tentativas: ${message}`,
        );
        throw new ServiceUnavailableException(MENSAGEM_ERP_INDISPONIVEL);
      }

      this.logger.error(`DbExplorerSP.executeQuery falhou: ${message}`);
      throw new InternalServerErrorException(message);
    }

    return this.parseRows<Record<string, any>>(envelope);
  }

  /** Primeira linha, ou null. */
  async queryFirst<T = Record<string, any>>(sql: string): Promise<T | null> {
    const rows = await this.query<T>(sql);
    return rows.length > 0 ? rows[0] : null;
  }

  /**
   * Grava um registro pelo CRUDServiceProvider.saveRecord.
   *
   * INSERT direto não serve: o TGFPAR tem 23 triggers (crédito, score, tabela
   * de preço, log) e o CODPARC não tem sequence — a numeração e as regras
   * vivem no ERP. Só o saveRecord respeita tudo isso.
   *
   * `key` ausente = inclusão; presente = alteração.
   */
  async saveRecord(
    entity: string,
    fields: Record<string, string | number | null>,
    key?: Record<string, string | number>,
  ): Promise<Record<string, any>> {
    const localFields: Record<string, { $: string }> = {};
    for (const [name, value] of Object.entries(fields)) {
      if (value === null || value === undefined) continue;
      localFields[name.toUpperCase()] = { $: String(value) };
    }

    const dataRow: Record<string, any> = { localFields };

    if (key) {
      const parsedKey: Record<string, { $: string }> = {};
      for (const [name, value] of Object.entries(key)) {
        parsedKey[name.toUpperCase()] = { $: String(value) };
      }
      dataRow.key = parsedKey;
    }

    const requestBody = {
      dataSet: {
        rootEntity: entity,
        includePresentationFields: 'N',
        dataRow,
        entity: {
          fieldset: { list: Object.keys(localFields).join(',') },
        },
      },
    };

    const data = await this.comReconexao((token) =>
      this.post('CRUDServiceProvider.saveRecord', requestBody, token),
    );

    if (data?.status !== '1') {
      const message = data?.statusMessage
        ? this.decode(data.statusMessage)
        : 'Não foi possível gravar no ERP';
      this.logger.error(`saveRecord(${entity}) falhou: ${message}`);
      throw new BadRequestException(message);
    }

    return this.parseSavedRecord(data);
  }

  /**
   * Chama um serviço de nota (CACSP.*).
   *
   * Estes serviços NÃO respondem no /mge — só no /mgecom. A API antiga tinha
   * uma lista explícita disso (`RequestService::isMgeCom`); aqui a troca é na
   * URL, porque o resto do protocolo é idêntico.
   *
   * Usar CACSP em vez de INSERT não é preferência: a TGFCAB tem 51 triggers
   * (numeração, estoque, preço, imposto, comissão). Só o serviço do ERP
   * respeita essas regras.
   */
  async invokeCom(
    serviceName: string,
    requestBody: Record<string, any>,
  ): Promise<Record<string, any>> {
    let token = await this.session_();

    let envelope = await this.postCom(serviceName, requestBody, token);

    if (this.isSessionError(envelope)) {
      token = await this.session_(true);
      envelope = await this.postCom(serviceName, requestBody, token);
    }

    if (envelope?.status !== '1') {
      const message = envelope?.statusMessage
        ? this.decode(envelope.statusMessage)
        : `Não foi possível executar ${serviceName}`;
      this.logger.error(`${serviceName} falhou: ${message}`);
      throw new BadRequestException(message);
    }

    return (envelope.responseBody ?? {}) as Record<string, any>;
  }

  /**
   * Mesma coisa do `invokeCom`, mas no endpoint `/mge/`.
   *
   * Nem todo serviço vive no mgecom: o `DatasetSP.removeRecord`, por exemplo,
   * é do mge. A API antiga mantinha uma lista de quem vai para onde
   * (`RequestService::isMgeCom`).
   */
  async invoke(
    serviceName: string,
    requestBody: Record<string, any>,
  ): Promise<Record<string, any>> {
    let token = await this.session_();

    let envelope = await this.post(serviceName, requestBody, token);

    if (this.isSessionError(envelope)) {
      token = await this.session_(true);
      envelope = await this.post(serviceName, requestBody, token);
    }

    if (envelope?.status !== '1') {
      const message = envelope?.statusMessage
        ? this.decode(envelope.statusMessage)
        : `Falha ao executar ${serviceName}`;
      this.logger.error(`${serviceName} falhou: ${message}`);
      throw new BadRequestException(message);
    }

    return envelope.responseBody ?? {};
  }

  /**
   * Dispara um botão de ação Java da Central de Notas sobre um pedido.
   *
   * É como o ERP expõe rotina customizada (o Pix, por exemplo): o código mora
   * no Sankhya, e chamar o botão é a única forma de rodar a mesma regra que o
   * usuário roda na tela. Vive no `/mge/` e exige `application`/`resourceID`
   * na URL, como fazia a API antiga.
   */
  async executarBotao(idBotao: number, nunota: number): Promise<void> {
    const serviceName = 'ActionButtonsSP.executeJava';
    const requestBody = {
      javaCall: {
        actionID: String(idBotao),
        rows: { row: { field: { fieldName: 'NUNOTA', $: String(nunota) } } },
      },
    };
    const extra = {
      application: 'CentralNotas',
      resourceID: 'br.com.sankhya.com.mov.CentralNotas',
    };

    let token = await this.session_();
    let envelope = await this.post(serviceName, requestBody, token, extra);

    if (this.isSessionError(envelope)) {
      token = await this.session_(true);
      envelope = await this.post(serviceName, requestBody, token, extra);
    }

    if (envelope?.status !== '1') {
      const message = envelope?.statusMessage
        ? this.decode(envelope.statusMessage)
        : `Não foi possível executar o botão ${idBotao}`;
      this.logger.error(`Botão ${idBotao} falhou para ${nunota}: ${message}`);
      throw new BadRequestException(message);
    }
  }

  /** Chama com a sessão técnica; se ela caiu no ERP, refaz o login e repete uma vez. */
  private async comReconexao(
    chamar: (token: string) => Promise<SankhyaEnvelope>,
  ): Promise<SankhyaEnvelope> {
    const envelope = await chamar(await this.session_());
    if (!this.isSessionError(envelope)) return envelope;
    return chamar(await this.session_(true));
  }

  /**
   * Executa uma chamada somente leitura com:
   *  - no máximo 1 reconexão quando o ERP sinaliza sessão expirada;
   *  - até `ESPERAS_CONCORRENCIA_MS.length` novas tentativas com a mesma sessão
   *    e backoff curto + jitter quando o ERP cancela por concorrência.
   */
  private async executarLeitura(
    operacao: string,
    chamar: (token: string) => Promise<SankhyaEnvelope>,
  ): Promise<SankhyaEnvelope> {
    let token = await this.session_();
    let reconectou = false;
    let tentativasConcorrencia = 0;

    for (;;) {
      const envelope = await chamar(token);

      if (this.isConcurrencyError(envelope)) {
        if (tentativasConcorrencia < ESPERAS_CONCORRENCIA_MS.length) {
          const base = ESPERAS_CONCORRENCIA_MS[tentativasConcorrencia];
          const jitter = Math.floor(Math.random() * JITTER_CONCORRENCIA_MS);
          const esperaMs = base + jitter;
          tentativasConcorrencia++;
          this.logger.warn(
            `Sankhya ${operacao} cancelado por concorrência; repetindo com a mesma sessão ` +
              `(${tentativasConcorrencia}/${ESPERAS_CONCORRENCIA_MS.length}) em ${esperaMs}ms`,
          );
          await new Promise((r) => setTimeout(r, esperaMs));
          continue;
        }
        return envelope;
      }

      if (!reconectou && this.isSessionError(envelope)) {
        reconectou = true;
        token = await this.session_(true);
        continue;
      }

      return envelope;
    }
  }

  private async post(
    serviceName: string,
    requestBody: Record<string, any>,
    token: string,
    extra: Record<string, string> = {},
    somenteLeitura = false,
  ) {
    return this.enviarHttp<SankhyaEnvelope>(
      {
        method: 'POST',
        url: this.url,
        params: { serviceName, outputType: 'json', sessionId: token, ...extra },
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          Cookie: `JSESSIONID=${token}`,
          JSESSIONID: token,
        },
        data: { serviceName, requestBody },
        validateStatus: () => true,
      },
      { somenteLeitura, operacao: serviceName },
    );
  }

  private async postCom(
    serviceName: string,
    requestBody: Record<string, any>,
    token: string,
  ) {
    return this.enviarHttp<SankhyaEnvelope>(
      {
        method: 'POST',
        url: this.url.replace('/mge/', '/mgecom/'),
        // `mgeSession`, não `sessionId`: com o nome errado o mgecom responde
        // uma página HTML de login com HTTP 200, e o erro fica mudo.
        params: { serviceName, outputType: 'json', mgeSession: token },
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          Cookie: `JSESSIONID=${token}`,
          JSESSIONID: token,
        },
        data: { serviceName, requestBody },
        validateStatus: () => true,
      },
      { somenteLeitura: false, operacao: serviceName },
    );
  }

  /**
   * Consulta o CEP no serviço do próprio Sankhya.
   *
   * É a base de CEP do ERP, e devolve direto as chaves de endereço. Um CEP
   * pode ter mais de um logradouro (CEP de cidade inteira), por isso a lista.
   * `codend = 0` é resposta legítima: aponta o TSIEND "SEM ENDERECO".
   */
  async lookupCep(cep: string): Promise<CepResult[]> {
    const data = await this.executarLeitura(
      'PesquisaCepSP.obterDadosDoCep',
      (token) =>
        this.post(
          'PesquisaCepSP.obterDadosDoCep',
          { cep: { $: cep } },
          token,
          {},
          true,
        ),
    );

    if (data?.status !== '1') {
      const message = data?.statusMessage
        ? this.decode(data.statusMessage)
        : 'sem detalhe';
      if (this.isConcurrencyError(data)) {
        this.logger.error(
          `PesquisaCepSP(${cep}) falhou por concorrência após ` +
            `${ESPERAS_CONCORRENCIA_MS.length + 1} tentativas: ${message}`,
        );
        throw new ServiceUnavailableException(MENSAGEM_ERP_INDISPONIVEL);
      }
      this.logger.warn(`PesquisaCepSP(${cep}) falhou: ${message}`);
      return [];
    }

    const enderecos = (data as any)?.responseBody?.ceps?.enderecos;
    if (!enderecos) return [];

    const list = Array.isArray(enderecos) ? enderecos : [enderecos];

    return list.map((e: any) => ({
      codend: Number(e.codEnd ?? 0),
      codbai: Number(e.codBairro ?? 0),
      codcid: Number(e.codCid ?? 0),
      logradouro: e.descEnd ?? null,
      bairro: e.descBairro ?? null,
      cidade: e.descCid ?? null,
    }));
  }

  /** O saveRecord devolve o registro gravado em `entities.entity`. */
  private parseSavedRecord(envelope: SankhyaEnvelope): Record<string, any> {
    const entity = envelope?.responseBody?.entities?.entity;
    const record = Array.isArray(entity) ? entity[0] : entity;

    if (!record || typeof record !== 'object') return {};

    const parsed: Record<string, any> = {};
    for (const [key, value] of Object.entries(record)) {
      if (key.startsWith('$')) continue;
      parsed[key.replace(/^f/, '').toLowerCase()] =
        value && typeof value === 'object' ? (value as any).$ : value;
    }
    return parsed;
  }

  private async executeQuery(
    sql: string,
    token: string,
  ): Promise<SankhyaEnvelope> {
    const data = await this.enviarHttp<SankhyaEnvelope>(
      {
        method: 'POST',
        url: this.url,
        params: {
          serviceName: 'DbExplorerSP.executeQuery',
          outputType: 'json',
          sessionId: token,
        },
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          Cookie: `JSESSIONID=${token}`,
          JSESSIONID: token,
        },
        data: {
          serviceName: 'DbExplorerSP.executeQuery',
          requestBody: { sql },
        },
        validateStatus: () => true,
      },
      { somenteLeitura: true, operacao: 'DbExplorerSP.executeQuery' },
    );

    return data ?? {};
  }

  /**
   * Executa a chamada HTTP ao Sankhya com retry curto para falhas transitórias
   * de DNS/conexão (EAI_AGAIN, ECONNREFUSED; e em leituras também ECONNRESET/
   * ETIMEDOUT). Escritas NUNCA repetem em timeout para não duplicar registros.
   */
  private async enviarHttp<T>(
    config: AxiosRequestConfig,
    opcoes: { somenteLeitura: boolean; operacao: string },
  ): Promise<T> {
    const esperas = [300, 900];
    const codigosRepetiveis = opcoes.somenteLeitura
      ? ERROS_REDE_LEITURA
      : ERROS_PRE_CONEXAO;

    for (let tentativa = 0; ; tentativa++) {
      try {
        const { data } = await this.http.request<T>(config);
        return data;
      } catch (err: any) {
        const code = String(err?.code ?? '');
        const ehTimeout =
          code === 'ECONNABORTED' ||
          code === 'ETIMEDOUT' ||
          /timeout/i.test(String(err?.message ?? ''));

        if (
          tentativa < esperas.length &&
          codigosRepetiveis.has(code)
        ) {
          this.logger.warn(
            `Sankhya ${opcoes.operacao} falhou (${code}); repetindo (${tentativa + 1}/${esperas.length})`,
          );
          await new Promise((r) => setTimeout(r, esperas[tentativa]));
          continue;
        }

        if (ehTimeout) {
          this.logger.error(
            `Sankhya ${opcoes.operacao} estourou o tempo limite: ${err?.message ?? code}`,
          );
          throw new GatewayTimeoutException(
            'O ERP demorou demais para responder. Tente novamente em instantes.',
          );
        }

        if (ERROS_REDE_LEITURA.has(code)) {
          this.logger.error(
            `Sankhya ${opcoes.operacao} indisponível (${code}): ${err?.message ?? ''}`,
          );
          throw new ServiceUnavailableException(MENSAGEM_ERP_INDISPONIVEL);
        }

        throw err;
      }
    }
  }

  /**
   * Identifica cancelamento por concorrência na mesma sessão HTTP do Sankhya:
   * "O serviço foi cancelado por situação de concorrência. Essa mesma sessão
   * HTTP fez a requisição duas vezes simultaneamente."
   */
  private isConcurrencyError(envelope: SankhyaEnvelope): boolean {
    if (envelope?.status === '1') return false;
    const message = envelope?.statusMessage ?? '';
    if (!message) return false;
    return /situa[çc][ãa]o de concorr[êe]ncia|requisi[çc][ãa]o duas vezes simultaneamente/i.test(
      this.decode(message),
    );
  }

  private isSessionError(envelope: SankhyaEnvelope): boolean {
    if (this.isConcurrencyError(envelope)) return false;
    if (envelope?.status === '3') return true;
    const message = envelope?.statusMessage ?? '';
    return /sess[ãa]o|session|n[ãa]o autenticado/i.test(this.decode(message));
  }

  /**
   * O DbExplorerSP devolve `{ fieldsMetadata: [{name}], rows: [[v1, v2]] }`.
   * Vira uma lista de objetos com chaves minúsculas, como o app espera.
   */
  private parseRows<T>(envelope: SankhyaEnvelope): T[] {
    const body = envelope?.responseBody;
    const rows: any[][] = body?.rows ?? [];
    const fields: string[] = (body?.fieldsMetadata ?? []).map((f: any) =>
      String(f?.name ?? '').toLowerCase(),
    );

    if (fields.length === 0 || rows.length === 0) return [];

    return rows.map((row) => {
      const obj: Record<string, any> = {};
      fields.forEach((name, i) => {
        obj[name] = row[i] ?? null;
      });
      return obj as T;
    });
  }

  /** O Sankhya devolve statusMessage em hex nas mensagens de erro de negócio. */
  private decode(message: string): string {
    if (/^[0-9a-fA-F]+$/.test(message) && message.length % 2 === 0) {
      try {
        return this.legivel(Buffer.from(message, 'hex').toString('utf8'));
      } catch {
        return message;
      }
    }
    return this.legivel(message);
  }

  /**
   * Extrai o motivo de um erro de gatilho do Sankhya.
   *
   * As validações customizadas levantam ORA-20101 com uma página HTML inteira
   * (logo, fontes, "Informações para o Implantador"), e o motivo real fica
   * numa linha no meio. Mostrar isso cru na tela do vendedor não ajuda: o que
   * importa é "Necessário Informar a Conta para Agrupamento".
   */
  private legivel(message: string): string {
    if (!message.includes('<')) return message;

    const motivo = /<b>\s*Motivo:\s*<\/b>([\s\S]*?)(?:<br|<p|$)/i.exec(message);
    const bruto = motivo ? motivo[1] : message;

    const limpo = bruto
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return limpo.length > 0 ? limpo : message;
  }
}

/**
 * Escapa string para interpolar em SQL Oracle via DbExplorerSP.
 *
 * O DbExplorerSP pré-processa comentários SQL (`--`, `/*`, `*\/`) sem respeitar
 * delimitadores de string, permitindo comer a aspa de fechamento (ORA-01756) e
 * escapar do literal. Neutralizamos esses marcadores e quebras de linha em laço
 * de ponto fixo (evitando recomposição como `-/*-` -> `--` ou `//**` -> `/*`),
 * preservando hífens simples (`ABC-123`) e barras (`1/2`).
 */
export function sqlString(value: string): string {
  let sanitized = String(value)
    .replace(/\0/g, '')
    .replace(/[\r\n]+/g, ' ');

  let prev: string;
  do {
    prev = sanitized;
    sanitized = sanitized.replace(/\/\*|\*\//g, '').replace(/--+/g, '-');
  } while (sanitized !== prev);

  return `'${sanitized.replace(/'/g, "''")}'`;
}

/** Garante que o valor é inteiro antes de entrar no SQL. */
export function sqlInt(value: number | string): number {
  const n = Number(value);
  if (!Number.isInteger(n)) {
    throw new BadRequestException('Parâmetro numérico inválido');
  }
  return n;
}
