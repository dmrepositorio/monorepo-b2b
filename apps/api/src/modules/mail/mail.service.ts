import { Injectable, Logger } from '@nestjs/common';
import { createTransport, Transporter } from 'nodemailer';

/**
 * Envio dos 3 e-mails do fluxo de conta (código de verificação, código de
 * senha e aviso de senha alterada).
 *
 * O original enfileirava com delay (15s/60s). Aqui o envio é direto: sem fila
 * no projeto, o delay só encurtaria a janela de validade do código.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter | null;
  private readonly from: string;

  constructor() {
    const host = process.env.MAIL_HOST;
    const port = Number(process.env.MAIL_PORT ?? 465);
    const user = process.env.MAIL_USERNAME;
    const pass = process.env.MAIL_PASSWORD;

    this.from = `"${process.env.MAIL_FROM_NAME ?? 'Social Distribuidora'}" <${
      process.env.MAIL_FROM_ADDRESS ?? user
    }>`;

    this.transporter = host
      ? createTransport({
          host,
          port,
          secure: port === 465,
          auth: user ? { user, pass } : undefined,
        })
      : null;

    if (!this.transporter) {
      this.logger.warn('MAIL_HOST não configurado — e-mails não serão enviados.');
    }
  }

  async sendVerificationCode(to: string, code: string, duration: string) {
    await this.send(
      to,
      'Código de verificação',
      `<p>Seu código de verificação é <strong>${code}</strong>.</p>
       <p>Ele expira em ${duration}.</p>`,
    );
  }

  async sendPasswordCode(to: string, code: string, duration: string) {
    await this.send(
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

  private async send(to: string, subject: string, html: string) {
    if (!this.transporter) {
      this.logger.warn(`E-mail "${subject}" para ${to} não enviado (SMTP off).`);
      return;
    }

    try {
      await this.transporter.sendMail({ from: this.from, to, subject, html });
    } catch (err) {
      // Não derruba o fluxo: o código já foi gravado e pode ser reenviado.
      this.logger.error(
        `Falha ao enviar "${subject}" para ${to}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
