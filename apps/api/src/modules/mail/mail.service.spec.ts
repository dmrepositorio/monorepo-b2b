import { HttpException, HttpStatus, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import * as nodemailer from 'nodemailer';
import {
  EMAIL_CONTA_JA_EXISTE_TEXTO,
  EMAIL_EM_USO_OUTRA_CONTA_TEXTO,
  MailService,
} from './mail.service';
import { SettingsService } from '../settings/settings.service';

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(),
}));

describe('MailService — avisos E2/E3, reserva de cooldown e logs sem e-mail (B2B-16)', () => {
  const EMAIL_TESTE = 'Cliente.Teste@Empresa-Ficticia.Test';
  const EMAIL_NORM = EMAIL_TESTE.toLowerCase();
  const EMAIL_HASH = createHash('sha256')
    .update(EMAIL_NORM)
    .digest('hex')
    .slice(0, 12);

  let service: MailService;
  let settings: {
    bloqueioEmail: jest.Mock;
    ordemSmtp: jest.Mock;
    credenciaisSmtp: jest.Mock;
  };
  let sendMailMock: jest.Mock;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    sendMailMock = jest.fn().mockResolvedValue({ messageId: 'ok' });
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: sendMailMock,
    });

    settings = {
      bloqueioEmail: jest.fn().mockResolvedValue({ ativo: true, minutos: 10 }),
      ordemSmtp: jest.fn().mockResolvedValue({ primeiro: 'principal' }),
      credenciaisSmtp: jest.fn(async (servidor: string) => ({
        host: servidor === 'principal' ? 'smtp.principal.test' : 'smtp.reserva.test',
        porta: 465,
        usuario: 'noreply@social.test',
        senha: 'secret',
        remetente_nome: 'Social Distribuidora',
        remetente_email: 'noreply@social.test',
      })),
    };

    service = new MailService(settings as unknown as SettingsService);
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  describe('formatos dos e-mails E1, E2 e E3 (D2)', () => {
    it('E1 envia código de verificação com duração', async () => {
      const ok = await service.sendVerificationCode(EMAIL_TESTE, '654321', '1 hora');
      expect(ok).toBe(true);
      expect(sendMailMock).toHaveBeenCalledTimes(1);
      const args = sendMailMock.mock.calls[0][0];
      expect(args.to).toBe(EMAIL_TESTE);
      expect(args.html).toContain('654321');
      expect(args.html).toContain('1 hora');
    });

    it('E2 envia aviso de conta já existente em texto simples pt-BR, sem código e sem link/token', async () => {
      const ok = await service.sendAccountAlreadyExistsNotice(EMAIL_TESTE);
      expect(ok).toBe(true);
      expect(sendMailMock).toHaveBeenCalledTimes(1);
      const args = sendMailMock.mock.calls[0][0];
      expect(args.to).toBe(EMAIL_TESTE);
      expect(args.text).toBe(EMAIL_CONTA_JA_EXISTE_TEXTO);
      expect(args.html).toBeUndefined();
      expect(args.text).not.toMatch(/https?:\/\//i);
      expect(args.text).not.toMatch(/\b\d{6}\b/);
    });

    it('E3 envia aviso de e-mail em uso em texto simples pt-BR, sem código e sem link/token', async () => {
      const ok = await service.sendEmailAlreadyInUseNotice(EMAIL_TESTE);
      expect(ok).toBe(true);
      expect(sendMailMock).toHaveBeenCalledTimes(1);
      const args = sendMailMock.mock.calls[0][0];
      expect(args.to).toBe(EMAIL_TESTE);
      expect(args.text).toBe(EMAIL_EM_USO_OUTRA_CONTA_TEXTO);
      expect(args.html).toBeUndefined();
      expect(args.text).not.toMatch(/https?:\/\//i);
      expect(args.text).not.toMatch(/\b\d{6}\b/);
    });
  });

  describe('reserva síncrona, liberação de cooldown e escopos codigo/aviso (D4 + Parte B)', () => {
    it('reserva síncrona devolve { permitido, token, escopo } sem lançar 429 e bloqueia segunda chamada no mesmo escopo', async () => {
      const reserva1 = await service.reservarIntervaloCodigo(EMAIL_TESTE, 'codigo');
      expect(reserva1.permitido).toBe(true);
      expect(reserva1.escopo).toBe('codigo');
      expect(typeof reserva1.token).toBe('number');

      const reserva2 = await service.reservarIntervaloCodigo(EMAIL_NORM, 'codigo');
      expect(reserva2).toEqual({ permitido: false, escopo: 'codigo' });

      await expect(service.exigirIntervaloCodigo(EMAIL_NORM)).rejects.toBeInstanceOf(
        HttpException,
      );
      await expect(service.exigirIntervaloCodigo(EMAIL_NORM)).rejects.toMatchObject({
        status: HttpStatus.TOO_MANY_REQUESTS,
      });
    });

    it('escopos codigo (E1/regenerate/redefine) e aviso (E2/E3) são isolados por endereço', async () => {
      // Aviso (E2) reservado não bloqueia codigo (E1/regenerate/redefine).
      const aviso1 = await service.reservarIntervaloCodigo(EMAIL_TESTE, 'aviso');
      expect(aviso1.permitido).toBe(true);

      const codigo1 = await service.reservarIntervaloCodigo(EMAIL_NORM, 'codigo');
      expect(codigo1.permitido).toBe(true);

      // Dentro do mesmo escopo, ambos continuam bloqueando repetição.
      expect(await service.reservarIntervaloCodigo(EMAIL_NORM, 'aviso')).toEqual({
        permitido: false,
        escopo: 'aviso',
      });
      expect(await service.reservarIntervaloCodigo(EMAIL_NORM, 'codigo')).toEqual({
        permitido: false,
        escopo: 'codigo',
      });

      // Liberar aviso não libera codigo, e token incorreto não libera a reserva ativa.
      service.liberarReservaCodigo(EMAIL_TESTE, (aviso1.token ?? 0) + 1, 'aviso');
      expect(await service.estaEmCooldown(EMAIL_TESTE, 'aviso')).toBe(true);

      service.liberarReservaCodigo(EMAIL_TESTE, aviso1.token, 'aviso');
      expect(await service.estaEmCooldown(EMAIL_TESTE, 'aviso')).toBe(false);
      expect(await service.estaEmCooldown(EMAIL_TESTE, 'codigo')).toBe(true);

      // Liberar codigo não afeta nova reserva de aviso.
      const aviso2 = await service.reservarIntervaloCodigo(EMAIL_TESTE, 'aviso');
      expect(aviso2.permitido).toBe(true);

      service.liberarReservaCodigo(EMAIL_TESTE, codigo1.token, 'codigo');
      expect(await service.estaEmCooldown(EMAIL_TESTE, 'codigo')).toBe(false);
      expect(await service.estaEmCooldown(EMAIL_TESTE, 'aviso')).toBe(true);
    });

    it('falha no envio SMTP com reserva prévia libera automaticamente apenas o escopo daquela reserva', async () => {
      sendMailMock.mockRejectedValue(new Error('SMTP timeout'));

      const reservaAviso = await service.reservarIntervaloCodigo(EMAIL_TESTE, 'aviso');
      const reservaCodigo = await service.reservarIntervaloCodigo(EMAIL_TESTE, 'codigo');
      expect(reservaAviso.permitido).toBe(true);
      expect(reservaCodigo.permitido).toBe(true);

      const enviado = await service.sendVerificationCode(
        EMAIL_TESTE,
        '123456',
        '1 hora',
        { reserva: reservaCodigo },
      );

      expect(enviado).toBe(false);
      // Cooldown de 'codigo' foi liberado, mas 'aviso' permanece intacto.
      expect(await service.estaEmCooldown(EMAIL_TESTE, 'aviso')).toBe(true);
      const novaReservaCodigo = await service.reservarIntervaloCodigo(
        EMAIL_TESTE,
        'codigo',
      );
      expect(novaReservaCodigo.permitido).toBe(true);
    });

    it('falha no envio de E2 ou E3 libera escopo aviso e sucesso bloqueia outro aviso sem bloquear codigo', async () => {
      sendMailMock.mockRejectedValueOnce(new Error('principal fail'));
      sendMailMock.mockRejectedValueOnce(new Error('reserva fail'));

      const r1 = await service.reservarIntervaloCodigo(EMAIL_TESTE, 'aviso');
      const ok1 = await service.sendAccountAlreadyExistsNotice(EMAIL_TESTE, {
        reserva: r1,
      });
      expect(ok1).toBe(false);

      // Liberado após falha -> permite tentar E3 no escopo aviso.
      sendMailMock.mockResolvedValueOnce({ messageId: 'ok' });
      const r2 = await service.reservarIntervaloCodigo(EMAIL_TESTE, 'aviso');
      expect(r2.permitido).toBe(true);
      const ok2 = await service.sendEmailAlreadyInUseNotice(EMAIL_TESTE, {
        reserva: r2,
      });
      expect(ok2).toBe(true);

      // Após sucesso, bloqueia próximo envio no escopo aviso...
      expect(await service.reservarIntervaloCodigo(EMAIL_TESTE, 'aviso')).toEqual({
        permitido: false,
        escopo: 'aviso',
      });
      // ...mas NÃO bloqueia o escopo codigo (E1/regenerate/redefine).
      const rCodigo = await service.reservarIntervaloCodigo(EMAIL_TESTE, 'codigo');
      expect(rCodigo.permitido).toBe(true);
    });

    it('fluxo sem reserva prévia (sendPasswordCode) grava cooldown no escopo codigo sem bloquear aviso', async () => {
      await service.exigirIntervaloCodigo(EMAIL_TESTE, 'codigo');
      const ok = await service.sendPasswordCode(EMAIL_TESTE, '999999', '15 minutos');
      expect(ok).toBe(true);

      await expect(service.exigirIntervaloCodigo(EMAIL_TESTE, 'codigo')).rejects.toMatchObject({
        status: HttpStatus.TOO_MANY_REQUESTS,
      });
      expect((await service.reservarIntervaloCodigo(EMAIL_TESTE, 'aviso')).permitido).toBe(
        true,
      );
    });

    it('enviarCodigoRedefinicaoSenha propaga falha SMTP e não grava o e-mail no log (inclusive se o erro ecoar o endereço)', async () => {
      sendMailMock
        .mockRejectedValueOnce(new Error(`550 User <${EMAIL_TESTE}> rejected`))
        .mockRejectedValueOnce(new Error(`421 Deferred for ${EMAIL_NORM}`));

      await expect(
        service.enviarCodigoRedefinicaoSenha(EMAIL_TESTE, '654321', '15 minutos'),
      ).rejects.toThrow();

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const warnMsg = String(warnSpy.mock.calls[0][0]);
      expect(warnMsg).toContain(`dest=${EMAIL_HASH}`);
      expect(warnMsg).not.toContain(EMAIL_TESTE);
      expect(warnMsg).not.toContain(EMAIL_NORM);
      expect(warnMsg).not.toContain('@');
    });

    it('quando bloqueio de e-mail está desligado no painel permite sem token e sem bloquear', async () => {
      settings.bloqueioEmail.mockResolvedValue({ ativo: false, minutos: 0 });
      const r1 = await service.reservarIntervaloCodigo(EMAIL_TESTE, 'codigo');
      const r2 = await service.reservarIntervaloCodigo(EMAIL_TESTE, 'codigo');
      expect(r1).toEqual({ permitido: true, escopo: 'codigo' });
      expect(r2).toEqual({ permitido: true, escopo: 'codigo' });
    });
  });

  describe('logs de falha sem endereço de e-mail (D6)', () => {
    it('remove o endereço de e-mail e usa identificador curto por hash sha256 no warn de fallback e no error final', async () => {
      sendMailMock
        .mockRejectedValueOnce(new Error(`550 User <${EMAIL_TESTE}> rejected`))
        .mockRejectedValueOnce(new Error(`421 Deferred for ${EMAIL_NORM}`));

      const ok = await service.sendVerificationCode(EMAIL_TESTE, '123456', '1 hora');
      expect(ok).toBe(false);

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const warnMsg = String(warnSpy.mock.calls[0][0]);
      expect(warnMsg).toContain(`dest=${EMAIL_HASH}`);
      expect(warnMsg).not.toContain(EMAIL_TESTE);
      expect(warnMsg).not.toContain(EMAIL_NORM);
      expect(warnMsg).not.toContain('@');

      expect(errorSpy).toHaveBeenCalledTimes(1);
      const errMsg = String(errorSpy.mock.calls[0][0]);
      expect(errMsg).toContain(`dest=${EMAIL_HASH}`);
      expect(errMsg).not.toContain(EMAIL_TESTE);
      expect(errMsg).not.toContain(EMAIL_NORM);
      expect(errMsg).not.toContain('@');
    });
  });
});
