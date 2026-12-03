import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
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

export const REGENERATE_UNIFORM_MESSAGE =
  'Se o cadastro existir, enviaremos um código de verificação para o e-mail cadastrado.';

// Piso mínimo de resposta no reenvio de código para que pequenas diferenças de
// I/O local (atualização no Postgres) não revelem se o CNPJ tem conta.
export const MIN_REGENERATE_DURATION_MS = 200;

export const REDEFINE_UNIFORM_MESSAGE =
  'Se este CNPJ tiver conta, enviamos um código para o e-mail cadastrado. Se não receber em alguns minutos, fale com o seu vendedor.';

export const CHANGE_PASSWORD_INVALID_CODE_MESSAGE =
  'Código inválido ou expirado';

// Piso mínimo de resposta na solicitação de redefinição de senha (B2B-26).
export const MIN_REDEFINE_DURATION_MS = 200;

// Hash bcrypt fixo (custo 10, mesmo de BCRYPT_ROUNDS) usado em `changePassword`
// quando não há usuário ou código gravado, para equalizar o tempo de CPU.
const DUMMY_PASSWORD_CODE_HASH =
  '$2b$10$nen9x4WMJpXL7csdWMRFXO5SOVtVcfZqbdY7WA4UTA0zn8/Vacktm';

const MAX_POSTGRES_BIGINT = 9_223_372_036_854_775_807n;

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
    }

    await this.aguardarPiso(inicio, MIN_REGENERATE_DURATION_MS);
    return REGENERATE_UNIFORM_MESSAGE;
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

    // Preserva o cooldown de e-mail sem transformá-lo em oráculo de existência.
    try {
      await this.mail.exigirIntervaloCodigo(emailUsuario);
    } catch (err) {
      if (
        err instanceof HttpException &&
        err.getStatus() === HttpStatus.TOO_MANY_REQUESTS
      ) {
        return;
      }
      throw err;
    }

    const isVerification = !user.email_verified_at;
    const ttl = isVerification ? VERIFICATION_TTL_MIN : PASSWORD_CODE_TTL_MIN;
    const verificationCodeHash = await codeHashPromise;

    await this.prisma.users.update({
      where: { id: user.id },
      data: {
        verification_code: verificationCodeHash,
        verification_expires_at: this.minutesFromNow(ttl),
        updated_at: new Date(),
      },
    });

    // Envio fora do caminho da resposta: latência de SMTP não deve revelar se
    // a conta existe e disparou OTP.
    const envio = isVerification
      ? this.mail.sendVerificationCode(emailUsuario, code, '1 hora')
      : this.mail.sendPasswordCode(emailUsuario, code, '15 minutos');

    void envio.catch((err) => {
      this.logger.error(
        `Falha ao despachar código em segundo plano em PUT /api/user/regenerate: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    });
  }

  private async aguardarPiso(inicioMs: number, pisoMs: number): Promise<void> {
    const restante = pisoMs - (performance.now() - inicioMs);
    if (restante <= 0) return;
    await new Promise<void>((resolve) => setTimeout(resolve, restante));
  }

  /**
   * Abre a redefinição de senha e envia o código de forma uniforme (B2B-26).
   *
   * Qualquer CNPJ de formato válido recebe sempre HTTP 200 com o mesmo corpo
   * (sem e-mail mascarado e sem id interno), executa bcrypt em paralelo à
   * consulta, cumpre o piso mínimo de tempo inclusive no caminho de exceção
   * e reserva o cooldown de forma síncrona antes de gravar/disparar o e-mail.
   */
  async redefinePassword(
    cgcCpf: string,
  ): Promise<{ usuario: number; detalhes: string }> {
    const bruto = String(cgcCpf ?? '').trim();
    const documento = onlyDigits(bruto);
    if (!bruto || !/^[\d.\-/\s]+$/.test(bruto) || !isCnpj(documento)) {
      throw new BadRequestException('Documento inválido');
    }

    const inicio = performance.now();
    const code = generateVerificationCode();
    const codeHashPromise = bcrypt.hash(code, BCRYPT_ROUNDS);

    let reservaAtiva: { email: string; token: number } | null = null;

    try {
      const integration = await this.prisma.user_integrations.findFirst({
        where: { type: 'company', users: { documento } },
        include: { users: true },
      });

      const user = integration?.users;
      if (!user) {
        this.logger.log(
          'POST /api/user/password/redefine ignorado: motivo=usuario_inexistente',
        );
      } else {
        const emailUsuario = user.email?.trim();
        if (!emailUsuario) {
          this.logger.log(
            'POST /api/user/password/redefine ignorado: motivo=sem_email_cadastrado',
          );
        } else {
          const reserva = await this.mail.reservarIntervaloCodigo(emailUsuario);
          if (!reserva.permitido) {
            this.logger.log(
              'POST /api/user/password/redefine ignorado: motivo=cooldown',
            );
          } else {
            if (reserva.token !== undefined) {
              reservaAtiva = { email: emailUsuario, token: reserva.token };
            }

            const verificationCodeHash = await codeHashPromise;

            await this.prisma.users.update({
              where: { id: user.id },
              data: {
                verification_code: verificationCodeHash,
                verification_expires_at: this.minutesFromNow(
                  PASSWORD_CODE_TTL_MIN,
                ),
                reset_password: true,
                updated_at: new Date(),
              },
            });

            // A partir daqui a liberação da reserva em caso de falha passa a
            // ser responsabilidade do envio em segundo plano.
            const tokenReserva = reserva.token;
            reservaAtiva = null;

            this.logger.log(
              'POST /api/user/password/redefine disparado: motivo=codigo_enviado',
            );

            void this.mail
              .enviarCodigoRedefinicaoSenha(emailUsuario, code, '15 minutos')
              .catch((err) => {
                this.mail.liberarReservaCodigo(emailUsuario, tokenReserva);
                const detalheBruto =
                  err instanceof Error ? err.message : String(err);
                const detalheSeguro = this.ocultarDadosSensiveisLog(
                  detalheBruto,
                  [emailUsuario, code],
                );
                this.logger.error(
                  `Falha ao despachar código em segundo plano em POST /api/user/password/redefine: ${detalheSeguro}`,
                );
              });
          }
        }
      }
    } catch (err) {
      if (reservaAtiva) {
        this.mail.liberarReservaCodigo(reservaAtiva.email, reservaAtiva.token);
      }
      throw err;
    } finally {
      await codeHashPromise.catch(() => undefined);
      await this.aguardarPiso(inicio, MIN_REDEFINE_DURATION_MS);
    }

    return {
      usuario: Number(documento),
      detalhes: REDEFINE_UNIFORM_MESSAGE,
    };
  }

  /**
   * Conclui a troca de senha.
   *
   * Aceita `:id` como CNPJ (14 dígitos ou inteiro sem zeros à esquerda vindo
   * do app Flutter/loja) e mantém compatibilidade com o id numérico interno
   * para fluxos abertos antes do deploy (expiram em 15 min).
   *
   * Qualquer recusa (inexistente, sem reset aberto, expirado ou código errado)
   * executa `bcrypt.compare` e devolve o mesmo 400 genérico; o motivo exato
   * fica apenas no log do servidor, sem CNPJ completo nem e-mail.
   */
  async changePassword(id: string, code: string, password: string): Promise<void> {
    if (!/^\d+$/.test(id)) {
      throw new BadRequestException('Identificador inválido');
    }

    const user = await this.findUserForPasswordChange(id);

    const hasValidHash =
      typeof user?.verification_code === 'string' &&
      user.verification_code.startsWith('$2');
    const codeMatches =
      (await bcrypt.compare(
        code,
        hasValidHash ? user!.verification_code! : DUMMY_PASSWORD_CODE_HASH,
      )) && hasValidHash;

    const now = new Date();
    let motivoRejeicao: string | null = null;
    if (!user) {
      motivoRejeicao = 'usuario_inexistente';
    } else if (!user.reset_password) {
      motivoRejeicao = 'reset_nao_aberto';
    } else if (!user.verification_code || !user.verification_expires_at) {
      motivoRejeicao = 'sem_codigo_pendente';
    } else if (now > user.verification_expires_at) {
      motivoRejeicao = 'codigo_expirado';
    } else if (!codeMatches) {
      motivoRejeicao = 'codigo_invalido';
    }

    if (motivoRejeicao) {
      this.logger.warn(
        `PUT /api/user/password/change rejeitado: motivo=${motivoRejeicao}`,
      );
      throw new BadRequestException(CHANGE_PASSWORD_INVALID_CODE_MESSAGE);
    }

    await this.prisma.users.update({
      where: { id: user!.id },
      data: {
        password: await bcrypt.hash(password, BCRYPT_ROUNDS),
        email_verified_at: user!.email_verified_at ?? now,
        reset_password: false,
        verification_code: null,
        verification_expires_at: null,
        updated_at: now,
      },
    });

    await this.mail.sendPasswordRedefinition(user!.email);
  }

  private async findUserForPasswordChange(id: string) {
    if (id.length === 14) {
      const integration = await this.prisma.user_integrations.findFirst({
        where: { type: 'company', users: { documento: id } },
        include: { users: true },
      });
      return integration?.users ?? null;
    }

    if (id.length > 14) {
      return null;
    }

    // `usuario` sai como `number` para compatibilidade com o app Flutter (`num`/`int`).
    // CNPJs com zero(s) à esquerda chegam aqui com menos de 14 dígitos e são
    // reconstruídos via padStart(14, '0') antes do fallback por id numérico legado.
    const cnpjComZeros = id.padStart(14, '0');
    let empresaPorCnpj = null;
    if (isCnpj(cnpjComZeros)) {
      const integration = await this.prisma.user_integrations.findFirst({
        where: { type: 'company', users: { documento: cnpjComZeros } },
        include: { users: true },
      });
      empresaPorCnpj = integration?.users ?? null;
      if (empresaPorCnpj?.reset_password) {
        return empresaPorCnpj;
      }
    }

    const numericId = BigInt(id);
    if (numericId <= 0n || numericId > MAX_POSTGRES_BIGINT) {
      return empresaPorCnpj;
    }

    const usuarioPorId = await this.prisma.users.findUnique({
      where: { id: numericId },
    });
    if (usuarioPorId?.reset_password) {
      return usuarioPorId;
    }

    return empresaPorCnpj ?? usuarioPorId ?? null;
  }

  private ocultarDadosSensiveisLog(texto: string, sensiveis: string[]): string {
    let resultado = texto;
    for (const item of sensiveis) {
      const alvo = item.trim();
      if (!alvo) continue;
      const escapado = alvo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      resultado = resultado.replace(new RegExp(escapado, 'gi'), '[oculto]');
    }
    return resultado;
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

  private minutesFromNow(minutes: number): Date {
    return new Date(Date.now() + minutes * 60_000);
  }
}
