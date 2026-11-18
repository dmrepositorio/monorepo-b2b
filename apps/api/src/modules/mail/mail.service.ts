import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { ServidorSmtp, SettingsService } from '../settings/settings.service';

/**
 * Envio dos 3 e-mails do fluxo de conta (código de verificação, código de
 * senha e aviso de senha alterada).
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
   * Último código entregue por e-mail. Em memória: reiniciar a API zera, o
   * que no pior caso deixa passar um código a mais.
   */
  private readonly ultimoCodigo = new Map<string, number>();

  constructor(private readonly settings: SettingsService) {}

  /**
   * Com o bloqueio ligado no painel, recusa outro código para o mesmo e-mail
   * antes do intervalo. Chamado **antes** de gerar o código novo: depois,
   * o código que a pessoa já recebeu deixaria de valer.
   */
  async exigirIntervaloCodigo(email: string) {
    const { ativo, minutos } = await this.settings.bloqueioEmail();
    if (!ativo) return;

    const ultimo = this.ultimoCodigo.get(email.trim().toLowerCase());
    if (!ultimo) return;

    const faltaMs = ultimo + minutos * 60_000 - Date.now();
    if (faltaMs <= 0) return;

    const falta = Math.ceil(faltaMs / 60_000);
    throw new HttpException(
      `Já enviamos um código para este e-mail. Confira a caixa de entrada e o ` +
        `spam, ou aguarde ${falta} minuto${falta > 1 ? 's' : ''} para pedir outro.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  async sendVerificationCode(to: string, code: string, duration: string) {
    await this.sendCodigo(
      to,
      'Código de verificação',
      `<p>Seu código de verificação é <strong>${code}</strong>.</p>
       <p>Ele expira em ${duration}.</p>`,
    );
  }

  async sendPasswordCode(to: string, code: string, duration: string) {
    await this.sendCodigo(
      to,
      'Código para redefinição de senha',
      `<p>Seu código para redefinir a senha é <strong>${code}</strong>.</p>
       <p>Ele expira em ${duration}.</p>`,
    );
  }

  async sendPasswordRedefinition(to: string) {
    await this.send(
      to,
      'Senha alterada',
      `<p>Sua senha foi alterada com sucesso.</p>
       <p>Se não foi você, entre em contato com o seu vendedor.</p>`,
    );
  }

  /**
   * E-mail de teste do painel. Ao contrário dos outros, a falha sobe, e vai
   * só pelo servidor escolhido: testar com reserva esconderia a falha.
   */
  async sendTest(to: string, servidor: ServidorSmtp = 'principal') {
    await this.entregarPor(
      servidor,
      to,
      'Teste de e-mail',
      '<p>Se você recebeu esta mensagem, o envio de e-mail do B2B está funcionando.</p>',
    );
  }

  /** Como `send`, mas marca a hora para o bloqueio — só se saiu de fato. */
  private async sendCodigo(to: string, subject: string, html: string) {
    if (await this.send(to, subject, html)) {
      this.ultimoCodigo.set(to.trim().toLowerCase(), Date.now());
    }
  }

  private async send(to: string, subject: string, html: string): Promise<boolean> {
    try {
      await this.entregar(to, subject, html);
      return true;
    } catch (err) {
      // Não derruba o fluxo: o código já foi gravado e pode ser reenviado.
      this.logger.error(
        `Falha ao enviar "${subject}" para ${to}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return false;
    }
  }

  private async entregar(to: string, subject: string, html: string) {
    const { primeiro } = await this.settings.ordemSmtp();
    const segundo: ServidorSmtp = primeiro === 'principal' ? 'reserva' : 'principal';
    const nome = (s: ServidorSmtp) => (s === 'principal' ? 'Resend' : 'SendPulse');

    try {
      await this.entregarPor(primeiro, to, subject, html);
    } catch (errPrimeiro) {
      const outro = await this.settings.credenciaisSmtp(segundo);
      if (!outro.host) throw errPrimeiro;

      const motivo =
        errPrimeiro instanceof Error ? errPrimeiro.message : String(errPrimeiro);
      this.logger.warn(
        `${nome(primeiro)} falhou em "${subject}" para ${to} (${motivo}); tentando ${nome(segundo)}.`,
      );
      try {
        await this.entregarPor(segundo, to, subject, html);
      } catch (errSegundo) {
        throw new Error(
          `${nome(primeiro)}: ${motivo}; ${nome(segundo)}: ${
            errSegundo instanceof Error ? errSegundo.message : String(errSegundo)
          }`,
        );
      }
    }
  }

  private async entregarPor(
    servidor: ServidorSmtp,
    to: string,
    subject: string,
    html: string,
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
      html,
    });
  }
}
