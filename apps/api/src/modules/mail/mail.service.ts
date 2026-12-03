import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { createTransport } from 'nodemailer';
import { ServidorSmtp, SettingsService } from '../settings/settings.service';

export const EMAIL_CONTA_JA_EXISTE_TEXTO =
  "Este CNPJ já tem conta na loja B2B. Para entrar, use 'Esqueci a senha' na tela de entrada. Se não foi você, ignore este e-mail.";

export const EMAIL_EM_USO_OUTRA_CONTA_TEXTO =
  'O e-mail cadastrado para este CNPJ já está em uso em outra conta da loja. Fale com o seu vendedor para atualizar o cadastro.';

export type ReservaIntervaloCodigo = {
  chave: string;
  reservadoEm: number;
};

export type OpcoesEnvioCodigo = {
  reserva?: ReservaIntervaloCodigo | null;
};

type ConteudoEmail = {
  html?: string;
  text?: string;
};

/**
 * Envio dos e-mails do fluxo de conta (código de verificação, código de
 * senha, avisos de cadastro já existente / e-mail em uso e aviso de senha
 * alterada).
 *
 * O original enfileirava com delay (15s/60s). Aqui o envio é direto: sem fila
 * no projeto, o delay só encurtaria a janela de validade do código.
 *
 * O servidor é lido a cada envio (painel > Configurações > E-mail, ou o
 * `.env`): trocar no painel vale na hora, sem reiniciar a API.
 *
 * São dois servidores (Resend e SendPulse). O painel escolhe qual tenta
 * primeiro; se ele falhar por qualquer motivo, tenta o outro, quando
 * configurado.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  /**
   * Último envio (ou reserva ativa) por e-mail. Em memória: reiniciar a API
   * zera, o que no pior caso deixa passar um envio a mais.
   */
  private readonly ultimoCodigo = new Map<string, number>();

  constructor(private readonly settings: SettingsService) {}

  /**
   * Com o bloqueio ligado no painel, recusa outro código para o mesmo e-mail
   * antes do intervalo. Chamado **antes** de gerar o código novo: depois,
   * o código que a pessoa já recebeu deixaria de valer.
   */
  async exigirIntervaloCodigo(email: string): Promise<void> {
    const { ativo, minutos } = await this.settings.bloqueioEmail();
    if (!ativo) return;

    this.validarIntervalo(this.normalizarEmail(email), minutos, Date.now());
  }

  /**
   * Valida o cooldown e grava a reserva em `ultimoCodigo` de forma síncrona
   * ANTES do disparo SMTP (sem TTL novo: usa a janela de cooldown existente).
   *
   * Se o envio não ocorrer ou falhar, chamar `liberarIntervaloCodigo(reserva)`
   * para devolver a janela.
   */
  async reservarIntervaloCodigo(
    email: string,
  ): Promise<ReservaIntervaloCodigo | null> {
    const { ativo, minutos } = await this.settings.bloqueioEmail();
    if (!ativo) return null;

    const chave = this.normalizarEmail(email);
    const agora = Date.now();
    this.validarIntervalo(chave, minutos, agora);

    this.ultimoCodigo.set(chave, agora);
    return { chave, reservadoEm: agora };
  }

  /** Libera uma reserva criada por `reservarIntervaloCodigo` caso ela ainda seja a ativa. */
  liberarIntervaloCodigo(reserva: ReservaIntervaloCodigo | null | undefined): void {
    if (!reserva) return;
    if (this.ultimoCodigo.get(reserva.chave) === reserva.reservadoEm) {
      this.ultimoCodigo.delete(reserva.chave);
    }
  }

  async sendVerificationCode(
    to: string,
    code: string,
    duration: string,
    opcoes?: OpcoesEnvioCodigo,
  ): Promise<boolean> {
    return this.sendCodigo(
      to,
      'Código de verificação',
      {
        html: `<p>Seu código de verificação é <strong>${code}</strong>.</p>
       <p>Ele expira em ${duration}.</p>`,
      },
      opcoes,
    );
  }

  async sendPasswordCode(
    to: string,
    code: string,
    duration: string,
    opcoes?: OpcoesEnvioCodigo,
  ): Promise<boolean> {
    return this.sendCodigo(
      to,
      'Código para redefinição de senha',
      {
        html: `<p>Seu código para redefinir a senha é <strong>${code}</strong>.</p>
       <p>Ele expira em ${duration}.</p>`,
      },
      opcoes,
    );
  }

  /** E2: aviso em texto simples quando o CNPJ já tem conta cadastrada. */
  async sendAccountAlreadyExistsNotice(
    to: string,
    opcoes?: OpcoesEnvioCodigo,
  ): Promise<boolean> {
    return this.sendCodigo(
      to,
      'Conta já existente na loja B2B',
      { text: EMAIL_CONTA_JA_EXISTE_TEXTO },
      opcoes,
    );
  }

  /** E3: aviso em texto simples quando o e-mail do CNPJ já está em uso em outra conta. */
  async sendEmailAlreadyInUseNotice(
    to: string,
    opcoes?: OpcoesEnvioCodigo,
  ): Promise<boolean> {
    return this.sendCodigo(
      to,
      'E-mail já em uso na loja B2B',
      { text: EMAIL_EM_USO_OUTRA_CONTA_TEXTO },
      opcoes,
    );
  }

  async sendPasswordRedefinition(to: string): Promise<void> {
    await this.send(to, 'Senha alterada', {
      html: `<p>Sua senha foi alterada com sucesso.</p>
       <p>Se não foi você, entre em contato com o seu vendedor.</p>`,
    });
  }

  /**
   * E-mail de teste do painel. Ao contrário dos outros, a falha sobe, e vai
   * só pelo servidor escolhido: testar com reserva esconderia a falha.
   */
  async sendTest(to: string, servidor: ServidorSmtp = 'principal') {
    await this.entregarPor(servidor, to, 'Teste de e-mail', {
      html: '<p>Se você recebeu esta mensagem, o envio de e-mail do B2B está funcionando.</p>',
    });
  }

  private normalizarEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  /** Identificador curto por hash SHA-256 para logs sem expor o endereço real. */
  private hashEmailParaLog(email: string): string {
    return createHash('sha256')
      .update(this.normalizarEmail(email))
      .digest('hex')
      .slice(0, 12);
  }

  private sanitizarMotivoErro(err: unknown, email: string): string {
    const bruto = err instanceof Error ? err.message : String(err);
    const normalizado = email.trim();
    const semEmail = normalizado
      ? bruto.replace(
          new RegExp(normalizado.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
          '[dest]',
        )
      : bruto;
    return semEmail.replace(
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
      '[dest]',
    );
  }

  private validarIntervalo(chave: string, minutos: number, agora: number): void {
    const ultimo = this.ultimoCodigo.get(chave);
    if (ultimo === undefined) return;

    const faltaMs = ultimo + minutos * 60_000 - agora;
    if (faltaMs <= 0) return;

    const falta = Math.ceil(faltaMs / 60_000);
    throw new HttpException(
      `Já enviamos um código para este e-mail. Confira a caixa de entrada e o ` +
        `spam, ou aguarde ${falta} minuto${falta > 1 ? 's' : ''} para pedir outro.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  /**
   * Como `send`, mantendo consistência com `ultimoCodigo`:
   * - Quando há reserva prévia (`opcoes?.reserva !== undefined`), não regrava
   *   `ultimoCodigo` no sucesso e libera a reserva se o envio falhar.
   * - Sem reserva prévia (ex.: `redefinePassword`), grava `ultimoCodigo` só
   *   após o envio confirmar.
   */
  private async sendCodigo(
    to: string,
    subject: string,
    conteudo: ConteudoEmail,
    opcoes?: OpcoesEnvioCodigo,
  ): Promise<boolean> {
    const temReserva = opcoes !== undefined && 'reserva' in opcoes;
    const enviado = await this.send(to, subject, conteudo);

    if (temReserva) {
      if (!enviado) {
        this.liberarIntervaloCodigo(opcoes.reserva);
      }
      return enviado;
    }

    if (enviado) {
      this.ultimoCodigo.set(this.normalizarEmail(to), Date.now());
    }
    return enviado;
  }

  private async send(
    to: string,
    subject: string,
    conteudo: ConteudoEmail,
  ): Promise<boolean> {
    try {
      await this.entregar(to, subject, conteudo);
      return true;
    } catch (err) {
      // Não derruba o fluxo: o código já foi gravado e pode ser reenviado.
      const destHash = this.hashEmailParaLog(to);
      const motivo = this.sanitizarMotivoErro(err, to);
      this.logger.error(
        `Falha ao enviar "${subject}" para dest=${destHash}: ${motivo}`,
      );
      return false;
    }
  }

  private async entregar(to: string, subject: string, conteudo: ConteudoEmail) {
    const { primeiro } = await this.settings.ordemSmtp();
    const segundo: ServidorSmtp = primeiro === 'principal' ? 'reserva' : 'principal';
    const nome = (s: ServidorSmtp) => (s === 'principal' ? 'Resend' : 'SendPulse');

    try {
      await this.entregarPor(primeiro, to, subject, conteudo);
    } catch (errPrimeiro) {
      const outro = await this.settings.credenciaisSmtp(segundo);
      if (!outro.host) throw errPrimeiro;

      const destHash = this.hashEmailParaLog(to);
      const motivo = this.sanitizarMotivoErro(errPrimeiro, to);
      this.logger.warn(
        `${nome(primeiro)} falhou em "${subject}" para dest=${destHash} (${motivo}); tentando ${nome(segundo)}.`,
      );
      try {
        await this.entregarPor(segundo, to, subject, conteudo);
      } catch (errSegundo) {
        throw new Error(
          `${nome(primeiro)}: ${motivo}; ${nome(segundo)}: ${this.sanitizarMotivoErro(
            errSegundo,
            to,
          )}`,
        );
      }
    }
  }

  private async entregarPor(
    servidor: ServidorSmtp,
    to: string,
    subject: string,
    conteudo: ConteudoEmail,
  ) {
    const c = await this.settings.credenciaisSmtp(servidor);
    if (!c.host) {
      throw new Error(
        servidor === 'reserva'
          ? 'Servidor de reserva não configurado.'
          : 'Servidor de e-mail não configurado.',
      );
    }

    const transporter = createTransport({
      host: c.host,
      port: c.porta,
      secure: c.porta === 465,
      auth: c.usuario ? { user: c.usuario, pass: c.senha ?? '' } : undefined,
      // O padrão do nodemailer espera minutos; servidor travado atrasaria a
      // reserva e o código de verificação.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });

    await transporter.sendMail({
      from: `"${c.remetente_nome}" <${c.remetente_email ?? c.usuario}>`,
      to,
      subject,
      ...(conteudo.html !== undefined ? { html: conteudo.html } : {}),
      ...(conteudo.text !== undefined ? { text: conteudo.text } : {}),
    });
  }
}
