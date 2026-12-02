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
import { MailService } from '../mail/mail.service';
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

export const REGISTER_UNIFORM_MESSAGE =
  'Se o cadastro existir, enviaremos um código de verificação para o e-mail cadastrado.';

// Piso mínimo de resposta no cadastro anônimo para que pequenas diferenças de
// I/O (leituras/escritas locais no Postgres) não revelem o estado do CNPJ.
export const MIN_REGISTER_DURATION_MS = 300;

@Injectable()
export class UserService {
  private readonly logger = new Logger(UserService.name);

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
   * antes da autenticação, todo CNPJ válido devolve a mesma mensagem genérica
   * com status 200, mesma ordem de trabalho criptográfico e envio do e-mail
   * fora do caminho da resposta.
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

    const inicio = performance.now();
    const documento = onlyDigits(cgcCpf);
    const code = generateVerificationCode();

    // Executa os dois hashes de bcrypt em todo CNPJ válido (em paralelo com as
    // consultas) para evitar distinção por tempo de CPU entre caminhos.
    const hashesPromise = Promise.all([
      bcrypt.hash(password, BCRYPT_ROUNDS),
      bcrypt.hash(code, BCRYPT_ROUNDS),
    ]);

    try {
      await this.processarCadastro(documento, code, hashesPromise, cadastro);
    } finally {
      await hashesPromise.catch(() => undefined);
    }

    await this.aguardarPiso(inicio);
    return REGISTER_UNIFORM_MESSAGE;
  }

  private async processarCadastro(
    documento: string,
    code: string,
    hashesPromise: Promise<[string, string]>,
    cadastro?: CreateCustomerDto,
  ): Promise<void> {
    let parceiro = await this.sankhya.findParceiroByDocumento(documento);

    // Autocadastro: o CNPJ ainda não é parceiro, então o cadastro vem junto.
    if (!parceiro && cadastro) {
      try {
        await this.customers.create({ ...cadastro, document: documento });
        parceiro = await this.sankhya.findParceiroByDocumento(documento);
      } catch (err) {
        if (err instanceof HttpException && err.getStatus() < 500) {
          this.logger.warn(
            `Autocadastro recusado em POST /api/user (status ${err.getStatus()})`,
          );
          return;
        }
        throw err;
      }
    }

    if (!parceiro) return;

    const emailParceiro = parceiro.email?.trim();
    if (!emailParceiro) return;

    const existing = await this.prisma.users.findFirst({ where: { documento } });

    if (existing?.password) return;

    // `users.email` é único: o e-mail vem do parceiro no ERP e pode já estar
    // numa conta de outro CNPJ. Sem isto o create estourava P2002 ("Erro interno").
    const mesmoEmail = await this.prisma.users.findFirst({
      // `documento: null` à parte: conta de vendedor não tem documento, e o
      // `NOT documento = x` do SQL descarta as linhas nulas.
      where: {
        email: { equals: emailParceiro, mode: 'insensitive' },
        OR: [{ documento: null }, { documento: { not: documento } }],
      },
      select: { id: true },
    });
    if (mesmoEmail) return;

    // Preserva o cooldown de e-mail sem transformá-lo em oráculo de existência.
    try {
      await this.mail.exigirIntervaloCodigo(emailParceiro);
    } catch (err) {
      if (
        err instanceof HttpException &&
        err.getStatus() === HttpStatus.TOO_MANY_REQUESTS
      ) {
        return;
      }
      throw err;
    }

    const codvend =
      parceiro.codvend ?? (await this.sankhya.findFallbackSeller())?.codvend ?? null;

    const [passwordHash, verificationCodeHash] = await hashesPromise;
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

    // Envio fora do caminho da resposta: latência de SMTP não deve revelar se
    // o cliente existe e recebeu o código.
    void this.mail
      .sendVerificationCode(emailParceiro, code, '1 hora')
      .catch((err) => {
        this.logger.error(
          `Falha ao despachar código de verificação em segundo plano: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      });
  }

  private async aguardarPiso(inicioMs: number): Promise<void> {
    const restante = MIN_REGISTER_DURATION_MS - (performance.now() - inicioMs);
    if (restante <= 0) return;
    await new Promise<void>((resolve) => setTimeout(resolve, restante));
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

  /** Reenvia o código — de verificação ou de troca de senha. */
  async regenerateCode(cgcCpf: string): Promise<void> {
    const user = await this.findCompanyUser(onlyDigits(cgcCpf));

    if (user.email_verified_at && !user.reset_password) {
      throw new BadRequestException(
        'Não é permitido gerar código de verificação para este usuário',
      );
    }

    await this.mail.exigirIntervaloCodigo(user.email);

    const code = generateVerificationCode();
    const isVerification = !user.email_verified_at;
    const ttl = isVerification ? VERIFICATION_TTL_MIN : PASSWORD_CODE_TTL_MIN;

    await this.prisma.users.update({
      where: { id: user.id },
      data: {
        verification_code: await bcrypt.hash(code, BCRYPT_ROUNDS),
        verification_expires_at: this.minutesFromNow(ttl),
        updated_at: new Date(),
      },
    });

    if (isVerification) {
      await this.mail.sendVerificationCode(user.email, code, '1 hora');
    } else {
      await this.mail.sendPasswordCode(user.email, code, '15 minutos');
    }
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
