import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import {
  MailService,
  ReservaIntervaloCodigo,
} from '../mail/mail.service';
import { CustomerService } from '../customer/customer.service';
import { CreateCustomerDto } from '../customer/dto/customer.dto';
import { isCnpj, onlyDigits } from '../../common/utils/documento.util';
import {
  generateVerificationCode,
  maskEmail,
} from '../../common/utils/verification-code.util';
import { PERMISSOES_DO_PERFIL } from '../admin/permissions.catalog';

const BCRYPT_ROUNDS = 10;
const VERIFICATION_TTL_MIN = 60;
// 15, e não 5: com o bloqueio de 10 min do painel ligado, um código de 5 min
// venceria antes de a pessoa poder pedir outro.
const PASSWORD_CODE_TTL_MIN = 15;

export const USER_UNIFORM_MESSAGE =
  'Enviamos um e-mail para o endereço cadastrado desse CNPJ, com o código ou com o que precisa ser corrigido. Se não receber em alguns minutos, fale com o seu vendedor.';

// Teto de trabalhos simultâneos de cadastro em segundo plano no processo.
export const MAX_CONCURRENT_REGISTER_JOBS = 20;

// Piso mínimo de resposta no reenvio de código para que pequenas diferenças de
// I/O local (atualização no Postgres) não revelem se o CNPJ tem conta.
export const MIN_REGENERATE_DURATION_MS = 200;

@Injectable()
export class UserService {
  private readonly logger = new Logger(UserService.name);
  private readonly registerJobsPendentes = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly sankhya: SankhyaRepository,
    private readonly mail: MailService,
    private readonly customers: CustomerService,
  ) {}

  /** Conta de empresa já cadastrada e com senha definida? */
  async exists(cgcCpf: string): Promise<boolean> {
    const integration = await this.prisma.user_integrations.findFirst({
      where: { type: 'company', users: { documento: onlyDigits(cgcCpf) } },
      include: { users: true },
    });

    return Boolean(integration?.users?.password);
  }

  /**
   * Cadastro da empresa.
   *
   * A conta passa a ser gravada localmente; o Sankhya entra só para validar
   * que o CNPJ é um parceiro ativo e para trazer CODPARC, e-mail e vendedor.
   *
   * Para não expor enumeração de clientes nem vazar e-mail (mesmo mascarado)
   * antes da autenticação, valida apenas formato (CNPJ PJ; senha já validada
   * pelo DTO), responde HTTP 200 imediatamente com a mensagem uniforme e
   * executa consulta ao ERP, autocadastro, gravação no Postgres e envio de
   * e-mail (E1/E2/E3) em segundo plano.
   */
  async register(
    cgcCpf: string,
    password: string,
    cadastro?: CreateCustomerDto,
  ): Promise<string> {
    if (!isCnpj(cgcCpf)) {
      throw new BadRequestException(
        'Apenas pessoas jurídicas podem criar uma conta B2B',
      );
    }

    if (this.registerJobsPendentes.size >= MAX_CONCURRENT_REGISTER_JOBS) {
      this.logger.warn(
        `Limite de ${MAX_CONCURRENT_REGISTER_JOBS} cadastros simultâneos em segundo plano atingido; solicitação descartada.`,
      );
      return USER_UNIFORM_MESSAGE;
    }

    const documento = onlyDigits(cgcCpf);
    const job = this.executarCadastroEmSegundoPlano(
      documento,
      password,
      cadastro,
    ).finally(() => {
      this.registerJobsPendentes.delete(job);
    });
    this.registerJobsPendentes.add(job);
    void job;

    return USER_UNIFORM_MESSAGE;
  }

  /** Aguarda a conclusão dos cadastros em segundo plano (útil em testes e shutdown). */
  async aguardarCadastrosPendentes(): Promise<void> {
    while (this.registerJobsPendentes.size > 0) {
      await Promise.allSettled([...this.registerJobsPendentes]);
    }
  }

  private async executarCadastroEmSegundoPlano(
    documento: string,
    password: string,
    cadastro?: CreateCustomerDto,
  ): Promise<void> {
    let emailParceiro: string | undefined;
    let code: string | undefined;

    try {
      let parceiro = await this.sankhya.findParceiroByDocumento(documento);

      // Autocadastro: o CNPJ ainda não é parceiro, então o cadastro vem junto.
      if (!parceiro && cadastro) {
        try {
          await this.customers.create({ ...cadastro, document: documento });
          parceiro = await this.sankhya.findParceiroByDocumento(documento);
        } catch (err) {
          if (err instanceof HttpException && err.getStatus() < 500) {
            this.logger.warn(
              `Cadastro ignorado em POST /api/user: autocadastro recusado (status ${err.getStatus()})`,
            );
            return;
          }
          throw err;
        }
      }

      if (!parceiro) {
        this.logger.log(
          'Cadastro ignorado em POST /api/user: CNPJ não encontrado no ERP.',
        );
        return;
      }

      emailParceiro = parceiro.email?.trim();
      if (!emailParceiro) {
        this.logger.log(
          'Cadastro ignorado em POST /api/user: cliente sem e-mail cadastrado no ERP.',
        );
        return;
      }

      const existing = await this.prisma.users.findFirst({ where: { documento } });

      // E2: CNPJ já tem conta ativa na loja.
      if (existing?.password) {
        const tentativa = await this.tentarReservarCooldown(emailParceiro);
        if (tentativa.bloqueado) {
          this.logger.log(
            'Cadastro ignorado em POST /api/user: e-mail em cooldown (conta já existente).',
          );
          return;
        }
        await this.enviarEmailComCooldown(
          'POST /api/user (E2)',
          tentativa.reserva,
          () =>
            this.mail.sendAccountAlreadyExistsNotice(emailParceiro!, {
              reserva: tentativa.reserva,
            }),
          [documento, emailParceiro],
        );
        return;
      }

      // E3: `users.email` é único e o e-mail do ERP já está em uso em outra conta.
      const mesmoEmail = await this.prisma.users.findFirst({
        // `documento: null` à parte: conta de vendedor não tem documento, e o
        // `NOT documento = x` do SQL descarta as linhas nulas.
        where: {
          email: { equals: emailParceiro, mode: 'insensitive' },
          OR: [{ documento: null }, { documento: { not: documento } }],
        },
        select: { id: true },
      });
      if (mesmoEmail) {
        const tentativa = await this.tentarReservarCooldown(emailParceiro);
        if (tentativa.bloqueado) {
          this.logger.log(
            'Cadastro ignorado em POST /api/user: e-mail em cooldown (e-mail em outra conta).',
          );
          return;
        }
        await this.enviarEmailComCooldown(
          'POST /api/user (E3)',
          tentativa.reserva,
          () =>
            this.mail.sendEmailAlreadyInUseNotice(emailParceiro!, {
              reserva: tentativa.reserva,
            }),
          [documento, emailParceiro],
        );
        return;
      }

      // E1: cliente elegível — reserva cooldown síncrono antes de gravar/enviar.
      const tentativa = await this.tentarReservarCooldown(emailParceiro);
      if (tentativa.bloqueado) {
        this.logger.log(
          'Cadastro ignorado em POST /api/user: e-mail em cooldown.',
        );
        return;
      }

      try {
        code = generateVerificationCode();
        const codvend =
          parceiro.codvend ??
          (await this.sankhya.findFallbackSeller())?.codvend ??
          null;

        const [passwordHash, verificationCodeHash] = await Promise.all([
          bcrypt.hash(password, BCRYPT_ROUNDS),
          bcrypt.hash(code, BCRYPT_ROUNDS),
        ]);
        const now = new Date();

        const data = {
          name: parceiro.nomeparc ?? parceiro.razaosocial ?? documento,
          email: emailParceiro,
          documento,
          password: passwordHash,
          email_verified_at: null,
          verification_code: verificationCodeHash,
          verification_expires_at: this.minutesFromNow(VERIFICATION_TTL_MIN),
          reset_password: false,
          released: true,
          // 'empresa', e não o default 'vendedor' do schema: é conta de cliente
          // PJ. O perfil é o que decide o conjunto de permissões abaixo.
          role: 'empresa',
          updated_at: now,
        };

        const user = existing
          ? await this.prisma.users.update({ where: { id: existing.id }, data })
          : await this.prisma.users.create({ data: { ...data, created_at: now } });

        await this.prisma.user_integrations.upsert({
          where: { user_id_type: { user_id: user.id, type: 'company' } },
          create: {
            user_id: user.id,
            type: 'company',
            erp_sync_id: String(parceiro.codparc),
            seller_code: codvend,
            created_at: now,
            updated_at: now,
          },
          update: {
            erp_sync_id: String(parceiro.codparc),
            seller_code: codvend,
            updated_at: now,
          },
        });

        // Sem isto a conta entra e não vê nada: `/api/products`, `/api/orders` e o
        // dashboard exigem permissão, o guard lê `user_permissions` a cada request,
        // e uma conta recém-criada não tinha nenhuma linha lá. A home logada ficava
        // vazia com "o catálogo não respondeu".
        //
        // `createMany` com `skipDuplicates` porque o cadastro pode ser refeito por
        // quem existia sem senha, e aí as linhas já estão gravadas.
        await this.prisma.user_permissions.createMany({
          data: PERMISSOES_DO_PERFIL.empresa.map((permission) => ({
            user_id: user.id,
            permission,
          })),
          skipDuplicates: true,
        });
      } catch (err) {
        this.mail.liberarIntervaloCodigo(tentativa.reserva);
        throw err;
      }

      await this.enviarEmailComCooldown(
        'POST /api/user (E1)',
        tentativa.reserva,
        () =>
          this.mail.sendVerificationCode(emailParceiro!, code!, '1 hora', {
            reserva: tentativa.reserva,
          }),
        [documento, emailParceiro, code],
      );
    } catch (err) {
      this.logger.error(
        `Falha ao processar cadastro em segundo plano: ${this.sanitizarErroParaLog(
          err,
          [documento, emailParceiro, cadastro?.email, code],
        )}`,
      );
    }
  }

  /**
   * Helper compartilhado de reserva síncrona do cooldown (POST /user e PUT /user/regenerate).
   * Usa a janela de cooldown existente em `MailService`, sem TTL novo.
   */
  private async tentarReservarCooldown(
    email: string,
  ): Promise<
    | { bloqueado: true }
    | { bloqueado: false; reserva: ReservaIntervaloCodigo | null }
  > {
    try {
      const reserva = await this.mail.reservarIntervaloCodigo(email);
      return { bloqueado: false, reserva };
    } catch (err) {
      if (
        err instanceof HttpException &&
        err.getStatus() === HttpStatus.TOO_MANY_REQUESTS
      ) {
        return { bloqueado: true };
      }
      throw err;
    }
  }

  /**
   * Helper compartilhado de envio com liberação de cooldown em caso de falha
   * (retorno `false` do `MailService` ou exceção lançada), sem vazar PII/código.
   */
  private async enviarEmailComCooldown(
    contexto: string,
    reserva: ReservaIntervaloCodigo | null,
    enviar: () => Promise<boolean | void>,
    sensiveis: Array<string | undefined | null> = [],
  ): Promise<void> {
    try {
      const enviado = await enviar();
      if (enviado === false) {
        this.mail.liberarIntervaloCodigo(reserva);
      }
    } catch (err) {
      this.mail.liberarIntervaloCodigo(reserva);
      this.logger.error(
        `Falha ao despachar e-mail em segundo plano (${contexto}): ${this.sanitizarErroParaLog(
          err,
          sensiveis,
        )}`,
      );
    }
  }

  private sanitizarErroParaLog(
    err: unknown,
    sensiveis: Array<string | undefined | null> = [],
  ): string {
    let texto = err instanceof Error ? err.message : String(err);
    for (const valor of sensiveis) {
      const limpo = valor?.trim();
      if (!limpo) continue;
      const escapado = limpo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      texto = texto.replace(new RegExp(escapado, 'gi'), '[redacted]');
    }
    return texto
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
      .replace(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g, '[cnpj]')
      .replace(/\b\d{14}\b/g, '[cnpj]');
  }

  /** Confirma o e-mail com o código recebido. */
  async verifyCode(cgcCpf: string, code: string): Promise<void> {
    const user = await this.findCompanyUser(onlyDigits(cgcCpf));

    if (user.email_verified_at) {
      throw new BadRequestException('Usuário já verificado');
    }

    await this.assertValidCode(user, code);

    await this.prisma.users.update({
      where: { id: user.id },
      data: {
        email_verified_at: new Date(),
        verification_code: null,
        verification_expires_at: null,
        updated_at: new Date(),
      },
    });
  }

  /**
   * Reenvia o código — de verificação ou de troca de senha.
   *
   * Para não expor oráculo de enumeração de CNPJs (B2B-20), devolve sempre
   * a mesma resposta genérica com status 200, executa o hash de bcrypt em
   * todos os caminhos e despacha o e-mail fora do caminho da resposta.
   */
  async regenerateCode(cgcCpf: string): Promise<string> {
    const inicio = performance.now();
    const documento = onlyDigits(cgcCpf);
    const code = generateVerificationCode();

    // Executa o hash de bcrypt em todo pedido (em paralelo com a consulta)
    // para evitar distinção por tempo de CPU entre CNPJ existente e inexistente.
    const codeHashPromise = bcrypt.hash(code, BCRYPT_ROUNDS);

    try {
      await this.processarReenvioCodigo(documento, code, codeHashPromise);
    } finally {
      await codeHashPromise.catch(() => undefined);
      // Aplica o piso também no caminho de exceção (ex.: falha de infraestrutura
      // em conta elegível) para não vazar existência por latência (B2B-25).
      await this.aguardarPiso(inicio, MIN_REGENERATE_DURATION_MS);
    }

    return USER_UNIFORM_MESSAGE;
  }

  private async processarReenvioCodigo(
    documento: string,
    code: string,
    codeHashPromise: Promise<string>,
  ): Promise<void> {
    if (!documento) return;

    const integration = await this.prisma.user_integrations.findFirst({
      where: { type: 'company', users: { documento } },
      include: { users: true },
    });

    const user = integration?.users;
    if (!user) return;

    if (user.email_verified_at && !user.reset_password) return;

    const emailUsuario = user.email?.trim();
    if (!emailUsuario) return;

    // Reserva síncrona do cooldown antes de gravar novo código/disparar SMTP
    // usando o mesmo helper compartilhado do POST /user (B2B-25).
    const tentativa = await this.tentarReservarCooldown(emailUsuario);
    if (tentativa.bloqueado) return;

    const isVerification = !user.email_verified_at;
    const ttl = isVerification ? VERIFICATION_TTL_MIN : PASSWORD_CODE_TTL_MIN;

    try {
      const verificationCodeHash = await codeHashPromise;

      await this.prisma.users.update({
        where: { id: user.id },
        data: {
          verification_code: verificationCodeHash,
          verification_expires_at: this.minutesFromNow(ttl),
          updated_at: new Date(),
        },
      });
    } catch (err) {
      this.mail.liberarIntervaloCodigo(tentativa.reserva);
      throw err;
    }

    // Envio fora do caminho da resposta: latência de SMTP não deve revelar se
    // a conta existe e disparou OTP. Em caso de falha, libera o cooldown.
    void this.enviarEmailComCooldown(
      'PUT /api/user/regenerate',
      tentativa.reserva,
      () =>
        isVerification
          ? this.mail.sendVerificationCode(emailUsuario, code, '1 hora', {
              reserva: tentativa.reserva,
            })
          : this.mail.sendPasswordCode(emailUsuario, code, '15 minutos', {
              reserva: tentativa.reserva,
            }),
      [documento, emailUsuario, code],
    );
  }

  private async aguardarPiso(inicioMs: number, pisoMs: number): Promise<void> {
    const restante = pisoMs - (performance.now() - inicioMs);
    if (restante <= 0) return;
    await new Promise<void>((resolve) => setTimeout(resolve, restante));
  }

  /** Abre a redefinição de senha e envia o código. */
  async redefinePassword(cgcCpf: string): Promise<{ usuario: number; detalhes: string }> {
    const documento = onlyDigits(cgcCpf);

    const integration = await this.prisma.user_integrations.findFirst({
      where: { type: 'company', users: { documento } },
      include: { users: true },
    });

    if (!integration?.users) {
      throw new NotFoundException('Usuário não encontrado');
    }

    const user = integration.users;
    await this.mail.exigirIntervaloCodigo(user.email);

    const code = generateVerificationCode();

    await this.prisma.users.update({
      where: { id: user.id },
      data: {
        verification_code: await bcrypt.hash(code, BCRYPT_ROUNDS),
        verification_expires_at: this.minutesFromNow(PASSWORD_CODE_TTL_MIN),
        reset_password: true,
        updated_at: new Date(),
      },
    });

    await this.mail.sendPasswordCode(user.email, code, '15 minutos');

    return {
      usuario: Number(user.id),
      detalhes: `Código de verificação enviado para o e-mail ${maskEmail(user.email)}`,
    };
  }

  /** Conclui a troca de senha. */
  async changePassword(id: string, code: string, password: string): Promise<void> {
    const userId = this.parseId(id);

    const user = await this.prisma.users.findUnique({ where: { id: userId } });

    if (!user) {
      throw new BadRequestException('Usuário não encontrado');
    }

    if (!user.reset_password) {
      throw new BadRequestException('Redefinição de senha não permitida');
    }

    await this.assertValidCode(user, code);

    await this.prisma.users.update({
      where: { id: user.id },
      data: {
        password: await bcrypt.hash(password, BCRYPT_ROUNDS),
        email_verified_at: user.email_verified_at ?? new Date(),
        reset_password: false,
        verification_code: null,
        verification_expires_at: null,
        updated_at: new Date(),
      },
    });

    await this.mail.sendPasswordRedefinition(user.email);
  }

  private async findCompanyUser(documento: string) {
    const integration = await this.prisma.user_integrations.findFirst({
      where: { type: 'company', users: { documento } },
      include: { users: true },
    });

    if (!integration?.users) {
      throw new BadRequestException('Usuário não encontrado');
    }

    return integration.users;
  }

  private async assertValidCode(
    user: { verification_code: string | null; verification_expires_at: Date | null },
    code: string,
  ): Promise<void> {
    if (!user.verification_code || !user.verification_expires_at) {
      throw new BadRequestException('Nenhum código de verificação pendente');
    }

    if (new Date() > user.verification_expires_at) {
      throw new BadRequestException('Código de verificação expirado');
    }

    if (!(await bcrypt.compare(code, user.verification_code))) {
      throw new BadRequestException('Código de verificação inválido');
    }
  }

  private parseId(id: string): bigint {
    if (!/^\d+$/.test(id)) {
      throw new BadRequestException('Identificador inválido');
    }
    return BigInt(id);
  }

  private minutesFromNow(minutes: number): Date {
    return new Date(Date.now() + minutes * 60_000);
  }
}
