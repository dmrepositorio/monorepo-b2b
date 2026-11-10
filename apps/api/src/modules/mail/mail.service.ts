import { Injectable, Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { SettingsService } from '../settings/settings.service';

/**
 * Envio dos 3 e-mails do fluxo de conta (código de verificação, código de
 * senha e aviso de senha alterada).
 *
 * O original enfileirava com delay (15s/60s). Aqui o envio é direto: sem fila
 * no projeto, o delay só encurtaria a janela de validade do código.
 *
 * O servidor é lido a cada envio (painel > Configurações > E-mail, ou o
 * `.env`): trocar no painel vale na hora, sem reiniciar a API.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly settings: SettingsService) {}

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

  /** E-mail de teste do painel. Ao contrário dos outros, a falha sobe. */
  async sendTest(to: string) {
    await this.entregar(
      to,
      'Teste de e-mail',
      '<p>Se você recebeu esta mensagem, o envio de e-mail do B2B está funcionando.</p>',
    );
  }

  private async send(to: string, subject: string, html: string) {
    try {
      await this.entregar(to, subject, html);
    } catch (err) {
      // Não derruba o fluxo: o código já foi gravado e pode ser reenviado.
      this.logger.error(
        `Falha ao enviar "${subject}" para ${to}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  private async entregar(to: string, subject: string, html: string) {
    const c = await this.settings.credenciaisSmtp();
    if (!c.host) throw new Error('Servidor de e-mail não configurado.');

    const transporter = createTransport({
      host: c.host,
      port: c.porta,
      secure: c.porta === 465,
      auth: c.usuario ? { user: c.usuario, pass: c.senha ?? '' } : undefined,
    });

    await transporter.sendMail({
      from: `"${c.remetente_nome}" <${c.remetente_email ?? c.usuario}>`,
      to,
      subject,
      html,
    });
  }
}
