import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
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

@Injectable()
export class UserService {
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

    const documento = onlyDigits(cgcCpf);
    let parceiro = await this.sankhya.findParceiroByDocumento(documento);

    // Autocadastro: o CNPJ ainda não é parceiro, então o cadastro vem junto.
    if (!parceiro && cadastro) {
      await this.customers.create({ ...cadastro, document: documento });
      parceiro = await this.sankhya.findParceiroByDocumento(documento);
    }

    if (!parceiro) {
      throw new BadRequestException('Cliente não encontrado');
    }

    if (!parceiro.email) {
      throw new BadRequestException(
        'Cliente sem e-mail cadastrado. Procure o seu vendedor para atualizar o cadastro.',
      );
    }

    const existing = await this.prisma.users.findFirst({ where: { documento } });

    if (existing?.password) {
      throw new BadRequestException('Usuário já cadastrado');
    }

    // `users.email` é único: o e-mail vem do parceiro no ERP e pode já estar
    // numa conta de outro CNPJ. Sem isto o create estourava P2002 ("Erro interno").
    const mesmoEmail = await this.prisma.users.findFirst({
      // `documento: null` à parte: conta de vendedor não tem documento, e o
      // `NOT documento = x` do SQL descarta as linhas nulas.
      where: {
        email: { equals: parceiro.email, mode: 'insensitive' },
        OR: [{ documento: null }, { documento: { not: documento } }],
      },
      select: { id: true },
    });
    if (mesmoEmail) {
      throw new BadRequestException(
        `Já existe uma conta cadastrada com o e-mail ${maskEmail(parceiro.email)}. Entre com ela ou procure o seu vendedor para atualizar o cadastro.`,
      );
    }

    const codvend =
      parceiro.codvend ?? (await this.sankhya.findFallbackSeller())?.codvend ?? null;

    await this.mail.exigirIntervaloCodigo(parceiro.email);

    const code = generateVerificationCode();
    const now = new Date();

    const data = {
      name: parceiro.nomeparc ?? parceiro.razaosocial ?? documento,
      email: parceiro.email,
      documento,
      password: await bcrypt.hash(password, BCRYPT_ROUNDS),
      email_verified_at: null,
      verification_code: await bcrypt.hash(code, BCRYPT_ROUNDS),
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

    await this.mail.sendVerificationCode(parceiro.email, code, '1 hora');

    return `Código de verificação enviado para o e-mail ${maskEmail(parceiro.email)}`;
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
