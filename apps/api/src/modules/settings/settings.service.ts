import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { consultarGoogleGeocoding } from '../../common/utils/google-geocoding.util';
import { isCnpj, onlyDigits } from '../../common/utils/documento.util';
import { StorageService } from '../checkin/storage.service';
import { NegotiationService } from '../negotiation/negotiation.service';
import {
  ARQUIVOS,
  CHAVES_DE_ARQUIVO,
  CHAVES_DE_TEXTO,
  CONTATO,
  COR_HEX,
  MARCA,
  MERCADOPAGO_CHAVES,
  MeioPagamentoMercadoPago,
  ModoMercadoPago,
  SOCIAIS,
  textoExiste,
} from './settings.catalog';
import type { SalvarMercadoPagoDto } from './settings.dto';
import { LicencaService } from '../../common/licenca/licenca.service';
import { RECURSOS } from '../../common/licenca/recursos.catalog';

/** Formatos aceitos. SVG entra porque logo é arte vetorial; ICO, pelo favicon. */
const MIMES = new Map([
  ['image/png', 'png'],
  ['image/svg+xml', 'svg'],
  ['image/webp', 'webp'],
  ['image/jpeg', 'jpg'],
  ['image/x-icon', 'ico'],
  ['image/vnd.microsoft.icon', 'ico'],
]);

const TAMANHO_MAXIMO = 2 * 1024 * 1024;

/**
 * Configuração do agente de orçamento. Fora do catálogo de textos de propósito:
 * `textos()` e `publicas()` só leem chaves do catálogo, então a chave do
 * OpenRouter nunca sai pela rota pública da vitrine.
 */
const AGENTE_CHAVE = 'openrouter_api_key';
const AGENTE_MODELO = 'agente_modelo';

/**
 * Chave da Google Geocoding API (coordenada do cliente no check-in). Fora do
 * catálogo de textos: nunca sai pela rota pública nem volta inteira ao painel.
 */
const GOOGLE_GEOCODING_KEY = 'google_geocoding_key';

/**
 * Servidor de e-mail. Também fora do catálogo de textos: a senha nunca sai
 * pela rota pública nem volta para o painel.
 */
const SMTP = {
  host: 'smtp_host',
  porta: 'smtp_porta',
  usuario: 'smtp_usuario',
  senha: 'smtp_senha',
  remetente_email: 'smtp_remetente_email',
  remetente_nome: 'smtp_remetente_nome',
} as const;

/**
 * Servidor de reserva (SendPulse): usado quando o principal falha. Só pelo
 * painel, sem `.env`.
 */
const SMTP_RESERVA = {
  host: 'smtp_reserva_host',
  porta: 'smtp_reserva_porta',
  usuario: 'smtp_reserva_usuario',
  senha: 'smtp_reserva_senha',
  remetente_email: 'smtp_reserva_remetente_email',
  remetente_nome: 'smtp_reserva_remetente_nome',
} as const;

export type ServidorSmtp = 'principal' | 'reserva';

const CHAVES_SMTP = { principal: SMTP, reserva: SMTP_RESERVA } as const;

/** Qual dos dois servidores tenta primeiro. Ausente = `principal` (Resend). */
const SMTP_PRIMEIRO = 'smtp_primeiro';

/** Bloqueio de códigos seguidos para o mesmo e-mail. */
const EMAIL_BLOQUEIO = {
  ativo: 'email_bloqueio_ativo',
  minutos: 'email_bloqueio_minutos',
} as const;
const EMAIL_BLOQUEIO_MINUTOS_PADRAO = 10;

/**
 * Atualização obrigatória do app. Fora do catálogo de textos: tem tela própria
 * no painel e rota própria para o app perguntar.
 */
const APP_VERSAO = {
  minima: 'app_versao_minima',
  atual: 'app_versao_atual',
  loja: 'app_versao_loja',
  mensagem: 'app_versao_mensagem',
  forcar: 'app_versao_forcar',
} as const;

const MENSAGEM_ATUALIZAR =
  'Uma nova versão do aplicativo está disponível. Por favor, atualize para continuar usando.';

/** -1, 0 ou 1. Parte que falta conta como 0: "1.2" == "1.2.0". */
function compararVersoes(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

export type ConfigSmtp = {
  host: string | null;
  porta: number;
  usuario: string | null;
  senha: string | null;
  remetente_email: string | null;
  remetente_nome: string;
  /** De onde veio: painel (Postgres), `.env` ou nenhum. */
  origem: 'painel' | 'env' | null;
};

export type ConfigMercadoPago = {
  /** Vale para pagar: ligado no painel e liberado na licença. */
  ativo: boolean;
  /** O que está gravado no painel, sem a licença (o formulário reenvia isto). */
  ativo_painel: boolean;
  /** Recurso `pagamento_online` liberado na licença. */
  liberado_licenca: boolean;
  modo: ModoMercadoPago;
  cnpj_teste: string | null;
  teste_access_token: string | null;
  teste_public_key: string | null;
  teste_webhook_secret: string | null;
  access_token: string | null;
  access_token_origem: 'painel' | 'env' | null;
  public_key: string | null;
  public_key_origem: 'painel' | 'env' | null;
  webhook_secret: string | null;
  webhook_secret_origem: 'painel' | 'env' | null;
  codtipvenda_cartao: number | null;
  codtipvenda_pix: number | null;
  codtipvenda_boleto: number | null;
  meios_disponiveis: Record<MeioPagamentoMercadoPago, boolean>;
};

/**
 * Configurações da vitrine.
 *
 * O arquivo vai para o MinIO (bucket padrão `app-b2b`, prefixo `config/`) e o
 * Postgres guarda o ponteiro — mesma divisão dos banners e das fotos.
 *
 * As URLs que saem daqui apontam para a **própria API**, e não para o MinIO: a
 * URL assinada do bucket expira em uma hora, e o logo vai dentro de página
 * renderizada no servidor e cacheada. Link que morre em 60 minutos deixaria o
 * site sem marca.
 */
@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly negotiations: NegotiationService,
    @Optional() private readonly licenca?: LicencaService,
  ) {}

  /**
   * O que o front e o painel leem sem sessão (apenas metadados das imagens da
   * marca/vitrine). `contato` e `social` não entram aqui porque nenhum cliente
   * público os consome hoje — o painel edita via `GET /settings/textos`
   * (autenticado).
   *
   * `logo_rodape` vazio devolve o do cabeçalho: quem tem uma arte só não
   * precisa subir duas vezes, e quem tem versão clara sobrescreve. Nulo nos
   * dois = o layout desenha a marca padrão.
   */
  async publicas() {
    const linhas = await this.prisma.settings.findMany({
      where: {
        chave: {
          in: [...CHAVES_DE_ARQUIVO, ...MARCA.map((m) => m.chave), 'telefone'],
        },
      },
    });
    const por = new Map(linhas.map((l) => [l.chave, l]));
    const texto = (chave: string) => por.get(chave)?.valor?.trim() || null;
    const cor = (chave: string) => {
      const v = texto(chave);
      return v && COR_HEX.test(v) ? v.toUpperCase() : null;
    };

    const cabecalho = this.formatar(por.get('logo'), 'logo');
    const rodape = this.formatar(por.get('logo_rodape'), 'logo-rodape');

    return {
      logo: cabecalho,
      logo_rodape: rodape,
      /** O que o rodapé deve usar de fato, já resolvido. */
      logo_rodape_efetivo: rodape ?? cabecalho,
      cabecalho_orcamento: this.formatar(
        por.get('cabecalho_orcamento'),
        'cabecalho-orcamento',
      ),
      favicon: this.formatar(por.get('favicon'), 'favicon'),
      /** Nulo = a loja usa o padrão do código. */
      marca: {
        nome: texto('marca_nome'),
        slogan: texto('marca_slogan'),
        descricao: texto('marca_descricao'),
        cor_primaria: cor('marca_cor_primaria'),
        cor_escura: cor('marca_cor_escura'),
        /** Telefone de atendimento do rodapé: dado público da empresa. */
        telefone: texto('telefone'),
        /** Textos de venda; nulo = padrão do front (ver textos-loja.ts). */
        chamada: texto('marca_chamada'),
        chamada_texto: texto('marca_chamada_texto'),
        aviso_topo: texto('marca_aviso_topo'),
        atendimento: texto('marca_atendimento'),
      },
      /** Recursos liberados na instância: a loja e o painel escondem o resto. */
      recursos: this.licenca ? await this.licenca.mapa() : null,
    };
  }

  /** O que o painel edita — inclui as chaves vazias, para montar o formulário. */
  async textos() {
    const linhas = await this.prisma.settings.findMany({
      where: { chave: { in: CHAVES_DE_TEXTO } },
    });
    const por = new Map(linhas.map((l) => [l.chave, l.valor]));

    return {
      contato: CONTATO.map((c) => ({ ...c, valor: por.get(c.chave) ?? '' })),
      sociais: SOCIAIS.map((r) => ({ ...r, valor: por.get(r.chave) ?? '' })),
      marca: MARCA.map((m) => ({ ...m, valor: por.get(m.chave) ?? '' })),
    };
  }

  /**
   * Grava um lote de textos.
   *
   * Em lote porque o painel salva o formulário inteiro de uma vez; um PATCH
   * por campo faria dez requisições para um botão só.
   *
   * Valor vazio **apaga** a linha em vez de gravar string vazia: o front
   * decide o que mostrar por "existe ou não", e `''` no banco viraria um
   * telefone em branco no rodapé.
   */
  async salvarTextos(valores: Record<string, string>) {
    const entradas = Object.entries(valores).filter(([chave]) =>
      textoExiste(chave),
    );

    // Marca: confere tudo antes de gravar qualquer coisa, para um campo
    // errado não deixar o formulário salvo pela metade.
    for (const [chave, bruto] of entradas) {
      const campo = MARCA.find((m) => m.chave === chave);
      const valor = (bruto ?? '').trim();
      if (!campo || !valor) continue;
      if (campo.tipo === 'color' && !COR_HEX.test(valor)) {
        throw new BadRequestException(
          `${campo.nome}: use o formato #RRGGBB (ex.: #E8233A).`,
        );
      }
      if (valor.length > campo.max) {
        throw new BadRequestException(
          `${campo.nome}: no máximo ${campo.max} caracteres.`,
        );
      }
    }

    for (const [chave, bruto] of entradas) {
      const valor = (bruto ?? '').trim();

      if (!valor) {
        await this.prisma.settings.deleteMany({ where: { chave } });
        continue;
      }

      await this.prisma.settings.upsert({
        where: { chave },
        create: { chave, valor },
        update: { valor, updated_at: new Date() },
      });
    }

    return this.publicas();
  }

  /** O que o painel mostra do agente: a chave só pelo final. */
  async agente() {
    const { chave, modelo } = await this.credenciaisAgente();
    return {
      modelo,
      chave_configurada: chave !== null,
      chave_final: chave ? `…${chave.slice(-4)}` : null,
    };
  }

  /** Chave vazia mantém a atual: o painel não tem como reenviá-la. */
  async salvarAgente(dados: { chave?: string; modelo: string }) {
    const gravar = (chave: string, valor: string) =>
      this.prisma.settings.upsert({
        where: { chave },
        create: { chave, valor },
        update: { valor, updated_at: new Date() },
      });

    const chave = dados.chave?.trim();
    if (chave) await gravar(AGENTE_CHAVE, chave);
    await gravar(AGENTE_MODELO, dados.modelo.trim());

    return this.agente();
  }

  /** Só para o agente chamar o OpenRouter. Nunca vai para resposta HTTP. */
  async credenciaisAgente(): Promise<{
    chave: string | null;
    modelo: string | null;
  }> {
    const linhas = await this.prisma.settings.findMany({
      where: { chave: { in: [AGENTE_CHAVE, AGENTE_MODELO] } },
    });
    const valor = (c: string) =>
      linhas.find((l) => l.chave === c)?.valor?.trim() || null;
    return { chave: valor(AGENTE_CHAVE), modelo: valor(AGENTE_MODELO) };
  }

  /**
   * Chave do Google para uso interno. A do painel manda; sem ela, vale o
   * `GOOGLE_GEOCODING_KEY` do `.env`.
   */
  async chaveGoogleGeocoding(): Promise<{
    chave: string | null;
    origem: 'painel' | 'env' | null;
  }> {
    const linha = await this.prisma.settings.findUnique({
      where: { chave: GOOGLE_GEOCODING_KEY },
    });
    const doPainel = linha?.valor?.trim();
    if (doPainel) return { chave: doPainel, origem: 'painel' };

    const doEnv = process.env.GOOGLE_GEOCODING_KEY?.trim();
    return doEnv ? { chave: doEnv, origem: 'env' } : { chave: null, origem: null };
  }

  /** O que o painel vê da chave: se existe, de onde vem e o final dela. */
  async googleGeocoding() {
    const { chave, origem } = await this.chaveGoogleGeocoding();
    return {
      configurada: chave !== null,
      origem,
      final: chave ? chave.slice(-4) : null,
    };
  }

  /**
   * Grava a chave do Google. Vazio apaga a do painel (volta o `.env`).
   *
   * Antes de gravar, faz uma consulta de verdade: chave sem faturamento ou
   * sem a Geocoding API ativada é recusada com a mensagem do próprio Google,
   * em vez de virar check-in comparado com o CEP em silêncio.
   */
  async salvarGoogleGeocoding(chave?: string) {
    const valor = chave?.trim();

    if (!valor) {
      await this.prisma.settings.deleteMany({
        where: { chave: GOOGLE_GEOCODING_KEY },
      });
      return this.googleGeocoding();
    }

    let resposta;
    try {
      resposta = await consultarGoogleGeocoding(
        this.prisma,
        valor,
        'Praça Dr. Pedro Ludovico Teixeira, Goiânia - GO',
      );
    } catch (erro: any) {
      throw new BadRequestException(
        `Não foi possível falar com o Google: ${erro?.message ?? 'erro de rede'}`,
      );
    }

    if (resposta.status !== 'OK') {
      throw new BadRequestException(
        `O Google recusou a chave (${resposta.status})` +
          (resposta.error_message ? `: ${resposta.error_message}` : '.'),
      );
    }

    await this.prisma.settings.upsert({
      where: { chave: GOOGLE_GEOCODING_KEY },
      create: { chave: GOOGLE_GEOCODING_KEY, valor },
      update: { valor, updated_at: new Date() },
    });

    return this.googleGeocoding();
  }

  /** O que o painel mostra do SMTP: tudo menos a senha. */
  async smtp(servidor: ServidorSmtp = 'principal') {
    const c = await this.credenciaisSmtp(servidor);
    return {
      host: c.host,
      porta: c.porta,
      usuario: c.usuario,
      remetente_email: c.remetente_email,
      remetente_nome: c.remetente_nome,
      senha_configurada: c.senha !== null,
      origem: c.origem,
    };
  }

  /**
   * Grava o SMTP do painel. Campo vazio apaga o ajuste; senha vazia mantém a
   * atual (o painel não a recebe de volta). Sem host no painel, vale o `.env`.
   */
  async salvarSmtp(
    dados: {
      host?: string;
      porta?: number;
      usuario?: string;
      senha?: string;
      remetente_email?: string;
      remetente_nome?: string;
    },
    servidor: ServidorSmtp = 'principal',
  ) {
    const SMTP = CHAVES_SMTP[servidor];
    const valores: [string, string][] = [
      [SMTP.host, dados.host?.trim() ?? ''],
      [SMTP.porta, dados.porta ? String(dados.porta) : ''],
      [SMTP.usuario, dados.usuario?.trim() ?? ''],
      [SMTP.remetente_email, dados.remetente_email?.trim() ?? ''],
      [SMTP.remetente_nome, dados.remetente_nome?.trim() ?? ''],
    ];
    const senha = dados.senha?.trim();
    if (senha) valores.push([SMTP.senha, senha]);
    // Sem host não há servidor: a senha antiga não pode ficar valendo sozinha.
    if (!dados.host?.trim()) valores.push([SMTP.senha, '']);

    for (const [chave, valor] of valores) {
      if (!valor) {
        await this.prisma.settings.deleteMany({ where: { chave } });
        continue;
      }
      await this.prisma.settings.upsert({
        where: { chave },
        create: { chave, valor },
        update: { valor, updated_at: new Date() },
      });
    }

    return this.smtp(servidor);
  }

  /**
   * Só para o envio de e-mail. Nunca vai inteira para resposta HTTP.
   *
   * Host gravado no painel manda em tudo; sem ele, vale o `.env` inteiro —
   * misturar os dois daria usuário de um servidor com senha de outro.
   */
  async credenciaisSmtp(servidor: ServidorSmtp = 'principal'): Promise<ConfigSmtp> {
    const SMTP = CHAVES_SMTP[servidor];
    const linhas = await this.prisma.settings.findMany({
      where: { chave: { in: Object.values(SMTP) } },
    });
    const valor = (c: string) =>
      linhas.find((l) => l.chave === c)?.valor?.trim() || null;

    const host = valor(SMTP.host);
    if (host) {
      const usuario = valor(SMTP.usuario);
      return {
        host,
        porta: Number(valor(SMTP.porta) ?? 465),
        usuario,
        senha: valor(SMTP.senha),
        remetente_email: valor(SMTP.remetente_email) ?? usuario,
        remetente_nome: valor(SMTP.remetente_nome) ?? 'Social Distribuidora',
        origem: 'painel',
      };
    }

    if (servidor === 'reserva') {
      return {
        host: null,
        porta: 465,
        usuario: null,
        senha: null,
        remetente_email: null,
        remetente_nome: 'Social Distribuidora',
        origem: null,
      };
    }

    const env = process.env;
    return {
      host: env.MAIL_HOST || null,
      porta: Number(env.MAIL_PORT ?? 465),
      usuario: env.MAIL_USERNAME || null,
      senha: env.MAIL_PASSWORD || null,
      remetente_email: env.MAIL_FROM_ADDRESS || env.MAIL_USERNAME || null,
      remetente_nome: env.MAIL_FROM_NAME || 'Social Distribuidora',
      origem: env.MAIL_HOST ? 'env' : null,
    };
  }

  /** Ordem de envio: o primeiro tenta; se falhar, o outro. */
  async ordemSmtp(): Promise<{ primeiro: ServidorSmtp }> {
    const linha = await this.prisma.settings.findUnique({
      where: { chave: SMTP_PRIMEIRO },
    });
    return { primeiro: linha?.valor === 'reserva' ? 'reserva' : 'principal' };
  }

  async salvarOrdemSmtp(primeiro: ServidorSmtp) {
    if (primeiro === 'principal') {
      await this.prisma.settings.deleteMany({ where: { chave: SMTP_PRIMEIRO } });
    } else {
      await this.prisma.settings.upsert({
        where: { chave: SMTP_PRIMEIRO },
        create: { chave: SMTP_PRIMEIRO, valor: primeiro },
        update: { valor: primeiro, updated_at: new Date() },
      });
    }
    return this.ordemSmtp();
  }

  /** Se o mesmo e-mail pode receber outro código antes de N minutos. */
  async bloqueioEmail(): Promise<{ ativo: boolean; minutos: number }> {
    const linhas = await this.prisma.settings.findMany({
      where: { chave: { in: Object.values(EMAIL_BLOQUEIO) } },
    });
    const valor = (c: string) => linhas.find((l) => l.chave === c)?.valor?.trim();
    const minutos = Number(valor(EMAIL_BLOQUEIO.minutos));
    return {
      ativo: valor(EMAIL_BLOQUEIO.ativo) === 'S',
      minutos: minutos > 0 ? minutos : EMAIL_BLOQUEIO_MINUTOS_PADRAO,
    };
  }

  async salvarBloqueioEmail(dados: { ativo: boolean; minutos: number }) {
    const valores: [string, string][] = [
      [EMAIL_BLOQUEIO.ativo, dados.ativo ? 'S' : ''],
      [EMAIL_BLOQUEIO.minutos, String(dados.minutos)],
    ];
    for (const [chave, valor] of valores) {
      if (!valor) {
        await this.prisma.settings.deleteMany({ where: { chave } });
        continue;
      }
      await this.prisma.settings.upsert({
        where: { chave },
        create: { chave, valor },
        update: { valor, updated_at: new Date() },
      });
    }
    return this.bloqueioEmail();
  }

  /** O que o painel edita da atualização do app. */
  async appVersao() {
    const linhas = await this.prisma.settings.findMany({
      where: { chave: { in: Object.values(APP_VERSAO) } },
    });
    const valor = (c: string) =>
      linhas.find((l) => l.chave === c)?.valor?.trim() || null;
    return {
      versao_minima: valor(APP_VERSAO.minima),
      versao_atual: valor(APP_VERSAO.atual),
      loja_url: valor(APP_VERSAO.loja),
      mensagem: valor(APP_VERSAO.mensagem),
      forcar: valor(APP_VERSAO.forcar) === 'S',
    };
  }

  /** Grava a regra. Campo vazio apaga o ajuste. */
  async salvarAppVersao(dados: {
    versao_minima?: string;
    versao_atual?: string;
    loja_url?: string;
    mensagem?: string;
    forcar: boolean;
  }) {
    const valores: [string, string][] = [
      [APP_VERSAO.minima, dados.versao_minima?.trim() ?? ''],
      [APP_VERSAO.atual, dados.versao_atual?.trim() ?? ''],
      [APP_VERSAO.loja, dados.loja_url?.trim() ?? ''],
      [APP_VERSAO.mensagem, dados.mensagem?.trim() ?? ''],
      [APP_VERSAO.forcar, dados.forcar ? 'S' : ''],
    ];
    for (const [chave, valor] of valores) {
      if (!valor) {
        await this.prisma.settings.deleteMany({ where: { chave } });
        continue;
      }
      await this.prisma.settings.upsert({
        where: { chave },
        create: { chave, valor },
        update: { valor, updated_at: new Date() },
      });
    }
    return this.appVersao();
  }

  /**
   * O que o app pergunta ao abrir. Sem versão mínima no painel, ninguém
   * precisa atualizar. Só bloqueia (`forcar_atualizacao`) quando a instalada
   * está abaixo da mínima **e** o painel mandou forçar.
   */
  async verificarAppVersao(instalada: string) {
    const c = await this.appVersao();
    const precisa =
      !!c.versao_minima && compararVersoes(instalada || '0.0.0', c.versao_minima) < 0;
    return {
      precisa_atualizar: precisa,
      forcar_atualizacao: precisa && c.forcar,
      versao_minima: c.versao_minima,
      versao_atual: c.versao_atual,
      mensagem: precisa ? (c.mensagem ?? MENSAGEM_ATUALIZAR) : null,
      loja_url: c.loja_url,
    };
  }

  /**
   * Trava de release do modo produção (T2).
   *
   * Nesta entrega o modo produção NÃO está liberado (sempre `false` em runtime,
   * sem fallback em variável de ambiente). Liberar produção exige decisão e PR
   * próprios. Mantido como método para que testes automatizados com mock possam
   * exercitar as travas F1-F4 do ramo de produção (R3).
   */
  modoProducaoLiberado(): boolean {
    return false;
  }

  /**
   * Credenciais, modo teste e CODTIPVENDA do Mercado Pago para uso interno da API.
   * Nunca retornar este objeto diretamente em resposta HTTP.
   *
   * Regras:
   * - `ativo`, `modo`, `cnpj_teste`, credenciais de teste e `CODTIPVENDA`:
   *   exclusivamente do painel (tabela `settings`), SEM fallback em `.env` (T1-T4, T6).
   * - Credenciais de produção (`access_token`, `public_key`, `webhook_secret`):
   *   painel (Postgres) tem prioridade sobre `.env` (D11).
   * - `ativo` ausente = `false`; `modo` ausente = `'teste'`.
   */
  async credenciaisMercadoPago(): Promise<ConfigMercadoPago> {
    const linhas = await this.prisma.settings.findMany({
      where: { chave: { in: Object.values(MERCADOPAGO_CHAVES) } },
    });
    const doPainel = (chave: string) =>
      linhas.find((l) => l.chave === chave)?.valor?.trim() || null;

    const resolverTextoComEnv = (
      chave: string,
      envKey: string,
    ): { valor: string | null; origem: 'painel' | 'env' | null } => {
      const painel = doPainel(chave);
      if (painel) return { valor: painel, origem: 'painel' };
      const env = process.env[envKey]?.trim() || null;
      return env ? { valor: env, origem: 'env' } : { valor: null, origem: null };
    };

    // T6: CODTIPVENDA vem SOMENTE das settings (sem fallback em .env).
    const resolverCodtipvenda = (chave: string): number | null => {
      const bruto = doPainel(chave) ?? '';
      if (!bruto) return null;
      const n = Number(bruto);
      return Number.isInteger(n) && n >= 1 ? n : null;
    };

    // Ligado no painel e liberado na licença: sem o recurso, o meio some.
    const ativo_painel = doPainel(MERCADOPAGO_CHAVES.ativo) === 'S';
    const liberado_licenca =
      !this.licenca || (await this.licenca.ligado(RECURSOS.PAGAMENTO_ONLINE));
    const ativo = ativo_painel && liberado_licenca;
    const modoBruto = doPainel(MERCADOPAGO_CHAVES.modo);
    const modo: ModoMercadoPago = modoBruto === 'producao' ? 'producao' : 'teste';

    const cnpjBruto = onlyDigits(doPainel(MERCADOPAGO_CHAVES.cnpj_teste) ?? '');
    const cnpj_teste = isCnpj(cnpjBruto) ? cnpjBruto : null;

    const teste_access_token = doPainel(MERCADOPAGO_CHAVES.teste_access_token);
    const teste_public_key = doPainel(MERCADOPAGO_CHAVES.teste_public_key);
    const teste_webhook_secret = doPainel(MERCADOPAGO_CHAVES.teste_webhook_secret);

    const accessToken = resolverTextoComEnv(
      MERCADOPAGO_CHAVES.access_token,
      'MERCADOPAGO_ACCESS_TOKEN',
    );
    const publicKey = resolverTextoComEnv(
      MERCADOPAGO_CHAVES.public_key,
      'MERCADOPAGO_PUBLIC_KEY',
    );
    const webhookSecret = resolverTextoComEnv(
      MERCADOPAGO_CHAVES.webhook_secret,
      'MERCADOPAGO_WEBHOOK_SECRET',
    );

    const codtipvenda_cartao = resolverCodtipvenda(
      MERCADOPAGO_CHAVES.codtipvenda_cartao,
    );
    const codtipvenda_pix = resolverCodtipvenda(MERCADOPAGO_CHAVES.codtipvenda_pix);
    const codtipvenda_boleto = resolverCodtipvenda(
      MERCADOPAGO_CHAVES.codtipvenda_boleto,
    );

    let meios_disponiveis: Record<MeioPagamentoMercadoPago, boolean> = {
      cartao: false,
      pix: false,
      boleto: false,
    };

    if (ativo) {
      if (modo === 'teste') {
        // T6: em modo teste não exige CODTIPVENDA — depende só de ativo +
        // 3 credenciais de teste + cnpj_teste.
        const testePronto = Boolean(
          teste_access_token &&
            teste_public_key &&
            teste_webhook_secret &&
            cnpj_teste,
        );
        meios_disponiveis = {
          cartao: testePronto,
          pix: testePronto,
          boleto: testePronto,
        };
      } else if (this.modoProducaoLiberado()) {
        const credenciaisBaseOk = Boolean(accessToken.valor && webhookSecret.valor);
        meios_disponiveis = {
          cartao: Boolean(credenciaisBaseOk && publicKey.valor && codtipvenda_cartao),
          pix: Boolean(credenciaisBaseOk && codtipvenda_pix),
          boleto: Boolean(credenciaisBaseOk && codtipvenda_boleto),
        };
      }
    }

    return {
      ativo,
      ativo_painel,
      liberado_licenca,
      modo,
      cnpj_teste,
      teste_access_token,
      teste_public_key,
      teste_webhook_secret,
      access_token: accessToken.valor,
      access_token_origem: accessToken.origem,
      public_key: publicKey.valor,
      public_key_origem: publicKey.origem,
      webhook_secret: webhookSecret.valor,
      webhook_secret_origem: webhookSecret.origem,
      codtipvenda_cartao,
      codtipvenda_pix,
      codtipvenda_boleto,
      meios_disponiveis,
    };
  }

  /**
   * O que o painel admin vê do Mercado Pago: nunca retorna segredos em claro
   * (`access_token`, `webhook_secret` e equivalentes de teste saem apenas como
   * flag + últimos 4 caracteres).
   */
  async mercadoPago() {
    const c = await this.credenciaisMercadoPago();
    return {
      // O valor gravado: devolver o efetivo faria o formulário regravar
      // "desligado" quando só a licença está cortada.
      ativo: c.ativo_painel,
      liberado_licenca: c.liberado_licenca,
      modo: c.modo,
      cnpj_teste: c.cnpj_teste,
      teste_access_token_configurado: c.teste_access_token !== null,
      teste_access_token_final: c.teste_access_token
        ? `…${c.teste_access_token.slice(-4)}`
        : null,
      teste_public_key: c.teste_public_key,
      teste_webhook_secret_configurado: c.teste_webhook_secret !== null,
      teste_webhook_secret_final: c.teste_webhook_secret
        ? `…${c.teste_webhook_secret.slice(-4)}`
        : null,
      access_token_configurado: c.access_token !== null,
      access_token_final: c.access_token ? `…${c.access_token.slice(-4)}` : null,
      access_token_origem: c.access_token_origem,
      public_key: c.public_key,
      public_key_origem: c.public_key_origem,
      webhook_secret_configurado: c.webhook_secret !== null,
      webhook_secret_final: c.webhook_secret ? `…${c.webhook_secret.slice(-4)}` : null,
      webhook_secret_origem: c.webhook_secret_origem,
      codtipvenda_cartao: c.codtipvenda_cartao,
      codtipvenda_pix: c.codtipvenda_pix,
      codtipvenda_boleto: c.codtipvenda_boleto,
      meios_disponiveis: c.meios_disponiveis,
    };
  }

  /**
   * F4: Retorna o conjunto de CODTIPVENDA configurados para o Mercado Pago
   * (cartão, Pix, boleto), independentemente da chave `mercadopago_ativo`
   * estar ligada ou desligada.
   */
  async codtipvendasMercadoPagoConfigurados(): Promise<Set<number>> {
    const linhas = await this.prisma.settings.findMany({
      where: {
        chave: {
          in: [
            MERCADOPAGO_CHAVES.codtipvenda_cartao,
            MERCADOPAGO_CHAVES.codtipvenda_pix,
            MERCADOPAGO_CHAVES.codtipvenda_boleto,
          ],
        },
      },
    });
    const set = new Set<number>();
    for (const l of linhas) {
      const n = Number(l.valor?.trim() ?? '');
      if (Number.isInteger(n) && n >= 1) set.add(n);
    }
    return set;
  }

  /**
   * Resolve o CODTIPVENDA configurado para um meio de pagamento online em
   * produção. Devolve `null` se desligado, em modo teste, sem liberação de
   * produção, sem CODTIPVENDA ou sem credenciais obrigatórias.
   */
  async codtipvendaMercadoPago(
    metodo: MeioPagamentoMercadoPago,
  ): Promise<number | null> {
    const c = await this.credenciaisMercadoPago();
    if (!c.ativo || c.modo !== 'producao' || !this.modoProducaoLiberado()) {
      return null;
    }
    if (!c.meios_disponiveis[metodo]) return null;
    if (metodo === 'cartao') return c.codtipvenda_cartao;
    if (metodo === 'pix') return c.codtipvenda_pix;
    return c.codtipvenda_boleto;
  }

  /**
   * Grava configurações, credenciais (teste e produção) e CODTIPVENDA do
   * Mercado Pago no painel admin.
   *
   * - T2: `modo: 'producao'` retorna 409 `'modo produção ainda não liberado'`.
   * - T4: `cnpj_teste` preenchido valida 14 dígitos e dígitos verificadores.
   * - Segredos vazios/ausentes preservam o valor salvo (para remover, usar
   *   `limpar_*`).
   * - Todo `CODTIPVENDA` preenchido é validado contra as negociações ativas do
   *   ERP (mesma leitura de `GET /negotiations`). Vazio/null limpa e desliga o meio.
   */
  async salvarMercadoPago(dados: SalvarMercadoPagoDto) {
    // T2: modo produção bloqueado nesta entrega.
    if (dados.modo === 'producao') {
      throw new ConflictException('modo produção ainda não liberado');
    }

    // T4: valida CNPJ da empresa de teste quando informado.
    let cnpjTesteNormalizado: string | null | undefined = undefined;
    if (dados.cnpj_teste !== undefined) {
      if (dados.cnpj_teste === null || dados.cnpj_teste.trim() === '') {
        cnpjTesteNormalizado = null;
      } else {
        const digitos = onlyDigits(dados.cnpj_teste);
        if (!isCnpj(digitos)) {
          throw new BadRequestException('CNPJ de teste inválido.');
        }
        cnpjTesteNormalizado = digitos;
      }
    }

    const codigosInformados: { rotulo: string; chave: string; valor: number }[] = [];

    const checarCodigo = (
      rotulo: string,
      chave: string,
      valor: number | null | undefined,
    ) => {
      if (valor === undefined || valor === null) return;
      if (!Number.isInteger(valor) || valor < 1) {
        throw new BadRequestException(`CODTIPVENDA de ${rotulo} inválido.`);
      }
      codigosInformados.push({ rotulo, chave, valor });
    };

    checarCodigo('cartão', MERCADOPAGO_CHAVES.codtipvenda_cartao, dados.codtipvenda_cartao);
    checarCodigo('Pix', MERCADOPAGO_CHAVES.codtipvenda_pix, dados.codtipvenda_pix);
    checarCodigo('boleto', MERCADOPAGO_CHAVES.codtipvenda_boleto, dados.codtipvenda_boleto);

    if (codigosInformados.length > 0) {
      const ativas = await this.negotiations.findAtivasPorCodigo();
      for (const item of codigosInformados) {
        if (!ativas.has(item.valor)) {
          throw new BadRequestException(
            `CODTIPVENDA ${item.valor} (${item.rotulo}) não encontrado ou inativo no ERP.`,
          );
        }
      }
    }

    const gravarOuRemover = async (chave: string, valor: string | null) => {
      if (!valor) {
        await this.prisma.settings.deleteMany({ where: { chave } });
        return;
      }
      await this.prisma.settings.upsert({
        where: { chave },
        create: { chave, valor },
        update: { valor, updated_at: new Date() },
      });
    };

    if (dados.ativo !== undefined) {
      await gravarOuRemover(MERCADOPAGO_CHAVES.ativo, dados.ativo ? 'S' : null);
    }

    if (dados.modo !== undefined) {
      await gravarOuRemover(MERCADOPAGO_CHAVES.modo, dados.modo);
    }

    if (cnpjTesteNormalizado !== undefined) {
      await gravarOuRemover(MERCADOPAGO_CHAVES.cnpj_teste, cnpjTesteNormalizado);
    }

    if (dados.limpar_teste_access_token) {
      await gravarOuRemover(MERCADOPAGO_CHAVES.teste_access_token, null);
    } else if (dados.teste_access_token?.trim()) {
      await gravarOuRemover(
        MERCADOPAGO_CHAVES.teste_access_token,
        dados.teste_access_token.trim(),
      );
    }

    if (dados.teste_public_key !== undefined) {
      const pubTeste = dados.teste_public_key?.trim() || null;
      await gravarOuRemover(MERCADOPAGO_CHAVES.teste_public_key, pubTeste);
    }

    if (dados.limpar_teste_webhook_secret) {
      await gravarOuRemover(MERCADOPAGO_CHAVES.teste_webhook_secret, null);
    } else if (dados.teste_webhook_secret?.trim()) {
      await gravarOuRemover(
        MERCADOPAGO_CHAVES.teste_webhook_secret,
        dados.teste_webhook_secret.trim(),
      );
    }

    if (dados.limpar_access_token) {
      await gravarOuRemover(MERCADOPAGO_CHAVES.access_token, null);
    } else if (dados.access_token?.trim()) {
      await gravarOuRemover(MERCADOPAGO_CHAVES.access_token, dados.access_token.trim());
    }

    if (dados.public_key !== undefined) {
      const pub = dados.public_key?.trim() || null;
      await gravarOuRemover(MERCADOPAGO_CHAVES.public_key, pub);
    }

    if (dados.limpar_webhook_secret) {
      await gravarOuRemover(MERCADOPAGO_CHAVES.webhook_secret, null);
    } else if (dados.webhook_secret?.trim()) {
      await gravarOuRemover(
        MERCADOPAGO_CHAVES.webhook_secret,
        dados.webhook_secret.trim(),
      );
    }

    if (dados.codtipvenda_cartao !== undefined) {
      await gravarOuRemover(
        MERCADOPAGO_CHAVES.codtipvenda_cartao,
        dados.codtipvenda_cartao ? String(dados.codtipvenda_cartao) : null,
      );
    }
    if (dados.codtipvenda_pix !== undefined) {
      await gravarOuRemover(
        MERCADOPAGO_CHAVES.codtipvenda_pix,
        dados.codtipvenda_pix ? String(dados.codtipvenda_pix) : null,
      );
    }
    if (dados.codtipvenda_boleto !== undefined) {
      await gravarOuRemover(
        MERCADOPAGO_CHAVES.codtipvenda_boleto,
        dados.codtipvenda_boleto ? String(dados.codtipvenda_boleto) : null,
      );
    }

    return this.mercadoPago();
  }

  /** O arquivo configurado e o tipo dele, para a rota de leitura entregar. */
  async lerArquivo(
    chave: string,
  ): Promise<{ conteudo: NodeJS.ReadableStream; mime: string }> {
    const linha = await this.prisma.settings.findUnique({ where: { chave } });

    if (!linha?.object_key) throw new NotFoundException('Arquivo não enviado');

    return {
      conteudo: await this.storage.ler(linha.object_key),
      mime: linha.mime ?? 'application/octet-stream',
    };
  }

  async salvarArquivo(chave: string, arquivo?: Express.Multer.File) {
    if (!arquivo) throw new BadRequestException('Envie o arquivo.');

    const ext = MIMES.get(arquivo.mimetype);
    if (!ext) {
      throw new BadRequestException('Use PNG, SVG, WebP, JPEG ou ICO.');
    }
    if (arquivo.size > TAMANHO_MAXIMO) {
      throw new BadRequestException('O arquivo passa de 2 MB.');
    }

    const anterior = await this.prisma.settings.findUnique({ where: { chave } });

    const objectKey = `config/${chave}-${randomUUID()}.${ext}`;
    await this.storage.enviar(objectKey, arquivo.buffer, arquivo.mimetype);

    try {
      await this.prisma.settings.upsert({
        where: { chave },
        create: {
          chave,
          object_key: objectKey,
          mime: arquivo.mimetype,
          bytes: arquivo.size,
        },
        update: {
          object_key: objectKey,
          mime: arquivo.mimetype,
          bytes: arquivo.size,
          updated_at: new Date(),
        },
      });
    } catch (erro) {
      // Sem isto o objeto fica órfão no bucket quando o upsert falha.
      await this.storage.remover(objectKey).catch(() => undefined);
      throw erro;
    }

    // O antigo só sai depois que o novo já está gravado: na ordem inversa, uma
    // falha no meio deixaria a loja sem marca nenhuma.
    if (anterior?.object_key) {
      await this.storage.remover(anterior.object_key).catch(() => undefined);
    }

    return this.publicas();
  }

  /** Volta para o padrão: a marca do layout, ou o logo do cabeçalho. */
  async removerArquivo(chave: string) {
    const linha = await this.prisma.settings.findUnique({ where: { chave } });

    if (!linha) return this.publicas();

    await this.prisma.settings.delete({ where: { chave } });
    if (linha.object_key) {
      await this.storage.remover(linha.object_key).catch(() => undefined);
    }

    return this.publicas();
  }

  /** Os arquivos configuráveis, para o painel montar a tela. */
  arquivos() {
    return { arquivos: ARQUIVOS };
  }

  private formatar(
    linha: { object_key: string | null; mime: string | null; updated_at: Date } | undefined,
    slug: string,
  ) {
    if (!linha?.object_key) return null;

    return {
      // Estável de propósito — ver o comentário da classe.
      url: `/api/settings/${slug}`,
      mime: linha.mime,
      // Muda a cada upload e serve de cache-buster no browser.
      versao: linha.updated_at.getTime(),
    };
  }
}
