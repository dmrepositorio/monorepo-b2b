import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import type { Parceiro } from '../sankhya/sankhya.repository';
import { ContasErpService } from '../erp-gateway/contas-erp.service';
import { ClientesGravacaoService } from '../erp-gateway/clientes-gravacao.service';
import {
  EscopoCooldown,
  MailService,
  ReservaIntervaloCodigo,
} from '../mail/mail.service';
import { CustomerService } from '../customer/customer.service';
import { CreateCustomerDto } from '../customer/dto/customer.dto';
import { isCnpj, onlyDigits } from '../../common/utils/documento.util';
import { generateVerificationCode } from '../../common/utils/verification-code.util';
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

const EMAIL_BASICO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_INTERNO_SOCIAL = /@socialdistribuidora\.com\.br$/i;

@Injectable()
export class UserService {
  private readonly logger = new Logger(UserService.name);
  private readonly registerJobsPendentes = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly contasErp: ContasErpService,
    private readonly gravacao: ClientesGravacaoService,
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
        `[register-descartado] em_andamento=${this.registerJobsPendentes.size} teto=${MAX_CONCURRENT_REGISTER_JOBS}`,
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
      let parceiro = await this.contasErp.clienteAtivoPorDocumento(documento);

      // Autocadastro: o CNPJ ainda não é parceiro, então o cadastro vem junto.
      if (!parceiro && cadastro) {
        try {
          await this.customers.create({ ...cadastro, document: documento });
          parceiro = await this.contasErp.clienteAtivoPorDocumento(documento);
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

      const emailResolvido = await this.resolverEmailCadastro(parceiro, cadastro);
      emailParceiro = emailResolvido?.email;
      if (!emailResolvido || !emailParceiro) {
        this.logger.log(
          'Cadastro ignorado em POST /api/user: cliente sem e-mail cadastrado no ERP.',
        );
        return;
      }

      const existing = await this.prisma.users.findFirst({ where: { documento } });

      // E2: CNPJ já tem conta na loja.
      if (existing?.password) {
        // Se a conta acabou de ser criada (ainda não verificada) e o envio do
        // código de verificação (E1) está no cooldown ativo (ex.: duplo clique
        // ou SMTP lento), não dispara E2 por cima do E1.
        if (
          !existing.email_verified_at &&
          (await this.mail.estaEmCooldown(emailParceiro, 'codigo'))
        ) {
          this.logger.log(
            'Cadastro ignorado em POST /api/user: e-mail em cooldown (verificação pendente).',
          );
          return;
        }

        const tentativa = await this.tentarReservarCooldown(emailParceiro, 'aviso');
        if (tentativa.bloqueado) {
          this.logger.log(
            'Cadastro ignorado em POST /api/user: e-mail em cooldown (conta já existente).',
          );
          return;
        }
        await this.enviarEmailComCooldown(
          'POST /api/user (E2)',
          emailParceiro,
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
        const tentativa = await this.tentarReservarCooldown(emailParceiro, 'aviso');
        if (tentativa.bloqueado) {
          this.logger.log(
            'Cadastro ignorado em POST /api/user: e-mail em cooldown (e-mail em outra conta).',
          );
          return;
        }
        await this.enviarEmailComCooldown(
          'POST /api/user (E3)',
          emailParceiro,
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
      const tentativa = await this.tentarReservarCooldown(emailParceiro, 'codigo');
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
          (await this.contasErp.vendedorPadrao()) ??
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
        this.mail.liberarReservaCodigo(
          emailParceiro,
          tentativa.reserva.token,
          tentativa.reserva.escopo,
        );
        throw err;
      }

      if (emailResolvido.atualizarNoErp) {
        try {
          // DatasetSP.save só com o EMAIL (o PUT da API REST não grava).
          await this.gravacao.alterar(parceiro.codparc, { email: emailParceiro });
          this.logger.log(
            `E-mail preenchido no ERP em POST /api/user: origem=${emailResolvido.origem}`,
          );
        } catch (err) {
          // Não impede o envio do código se alguma trigger legada do TGFPAR
          // recusar a gravação; a conta local já foi criada com o e-mail.
          this.logger.warn(
            `Falha ao atualizar e-mail no ERP em POST /api/user (origem=${emailResolvido.origem}): ${this.sanitizarErroParaLog(
              err,
              [documento, emailParceiro, cadastro?.email, code],
            )}`,
          );
        }
      }

      await this.enviarEmailComCooldown(
        'POST /api/user (E1)',
        emailParceiro,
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

  private async resolverEmailCadastro(
    parceiro: Parceiro,
    cadastro?: CreateCustomerDto,
  ): Promise<{
    email: string;
    atualizarNoErp: boolean;
    origem: 'erp_email' | 'erp_emailnfe' | 'erp_contato' | 'cadastro_formulario';
  } | null> {
    const direto = parceiro.email?.trim();
    if (direto) {
      return { email: direto, atualizarNoErp: false, origem: 'erp_email' };
    }

    const deEmailNfe = this.extrairPrimeiroEmailValido(parceiro.emailnfe, true);
    if (deEmailNfe) {
      return { email: deEmailNfe, atualizarNoErp: true, origem: 'erp_emailnfe' };
    }

    const emailsContato = await this.contasErp.emailsDeContato(
      parceiro.codparc,
    );
    for (const candidato of emailsContato) {
      const deContato = this.extrairPrimeiroEmailValido(candidato, true);
      if (deContato) {
        return { email: deContato, atualizarNoErp: true, origem: 'erp_contato' };
      }
    }

    const doFormulario = this.extrairPrimeiroEmailValido(cadastro?.email, false);
    if (doFormulario) {
      return {
        email: doFormulario,
        atualizarNoErp: true,
        origem: 'cadastro_formulario',
      };
    }

    return null;
  }

  private extrairPrimeiroEmailValido(
    valor: string | null | undefined,
    ignorarDominioInterno: boolean,
  ): string | null {
    if (!valor) return null;
    const candidatos = valor
      .split(/[;,]/)
      .map((item) => item.trim())
      .filter(
        (item) =>
          EMAIL_BASICO.test(item) &&
          (!ignorarDominioInterno || !EMAIL_INTERNO_SOCIAL.test(item)),
      );
    return candidatos[0] ?? null;
  }

  /**
   * Helper compartilhado de reserva síncrona do cooldown (POST /user e PUT /user/regenerate).
   * Usa a janela de cooldown existente em `MailService`, sem TTL novo,
   * separando os escopos `'codigo'` (E1/regenerate/redefine) e `'aviso'` (E2/E3).
   */
  private async tentarReservarCooldown(
    email: string,
    escopo: EscopoCooldown,
  ): Promise<
    | { bloqueado: true }
    | { bloqueado: false; reserva: ReservaIntervaloCodigo }
  > {
    const reserva = await this.mail.reservarIntervaloCodigo(email, escopo);
    if (!reserva.permitido) {
      return { bloqueado: true };
    }
    return { bloqueado: false, reserva };
  }

  /**
   * Helper compartilhado de envio com liberação de cooldown em caso de falha
   * (retorno `false` do `MailService` ou exceção lançada), sem vazar PII/código.
   */
  private async enviarEmailComCooldown(
    contexto: string,
    email: string,
    reserva: ReservaIntervaloCodigo,
    enviar: () => Promise<boolean | void>,
    sensiveis: Array<string | undefined | null> = [],
  ): Promise<void> {
    try {
      const enviado = await enviar();
      if (enviado === false) {
        this.mail.liberarReservaCodigo(email, reserva.token, reserva.escopo);
      }
    } catch (err) {
      this.mail.liberarReservaCodigo(email, reserva.token, reserva.escopo);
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
    const tentativa = await this.tentarReservarCooldown(emailUsuario, 'codigo');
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
      this.mail.liberarReservaCodigo(
        emailUsuario,
        tentativa.reserva.token,
        tentativa.reserva.escopo,
      );
      throw err;
    }

    // Envio fora do caminho da resposta: latência de SMTP não deve revelar se
    // a conta existe e disparou OTP. Em caso de falha, libera o cooldown.
    void this.enviarEmailComCooldown(
      'PUT /api/user/regenerate',
      emailUsuario,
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
          const reserva = await this.mail.reservarIntervaloCodigo(
            emailUsuario,
            'codigo',
          );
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
                this.mail.liberarReservaCodigo(
                  emailUsuario,
                  tokenReserva,
                  'codigo',
                );
                const detalheSeguro = this.sanitizarErroParaLog(err, [
                  documento,
                  emailUsuario,
                  code,
                ]);
                this.logger.error(
                  `Falha ao despachar código em segundo plano em POST /api/user/password/redefine: ${detalheSeguro}`,
                );
              });
          }
        }
      }
    } catch (err) {
      if (reservaAtiva) {
        this.mail.liberarReservaCodigo(
          reservaAtiva.email,
          reservaAtiva.token,
          'codigo',
        );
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
