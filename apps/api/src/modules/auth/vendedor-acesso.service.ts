import {
  BadRequestException,
  BadGatewayException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { origemGateway } from '../erp-gateway/vendedores-gateway.service';
import { PERMISSOES_DO_PERFIL } from '../admin/permissions.catalog';

export type Finalidade = 'convite' | 'senha';

/** Convite: tempo de o vendedor ver o e-mail. Senha: pedido na hora. */
const VALIDADE: Record<Finalidade, { ms: number; texto: string }> = {
  convite: { ms: 7 * 24 * 60 * 60_000, texto: '7 dias' },
  senha: { ms: 60 * 60_000, texto: '1 hora' },
};

export const BCRYPT_ROUNDS = 10;
export const LINK_INVALIDO = 'Link inválido ou vencido. Peça um novo.';

export type SituacaoAcesso = 'sem_acesso' | 'convidado' | 'ativo' | 'desativado';

export type AcessoVendedor = {
  codvend: number;
  situacao: SituacaoAcesso;
  email: string | null;
  convite_expira_em: string | null;
};

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Endereço da loja, onde fica a página do link. */
export function urlLoja(): string {
  const env = process.env.LOJA_PUBLIC_URL?.trim();
  if (env) return env.replace(/\/$/, '');
  // Na instalação padrão a API é `https://api-<domínio>/api` e a loja `https://<domínio>`.
  const api = process.env.API_PUBLIC_URL?.trim();
  if (api) return api.replace(/\/api\/?$/, '').replace('://api-', '://');
  throw new BadGatewayException('Endereço da loja não configurado (LOJA_PUBLIC_URL).');
}

/**
 * Acesso do vendedor com conta própria no B2B.
 *
 * O admin escolhe o vendedor no espelho do ERP e envia um convite por
 * e-mail. O link (uso único, com validade) leva à página da loja onde o
 * vendedor cria a senha, guardada com bcrypt. O mesmo tipo de link serve para
 * redefinir a senha. O Sankhya não participa: a API REST não valida senha.
 */
@Injectable()
export class VendedorAcessoService {
  private readonly logger = new Logger(VendedorAcessoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  /** Situação do acesso de todos os vendedores que já têm conta. */
  async acessos(): Promise<AcessoVendedor[]> {
    const vinculos = await this.prisma.user_integrations.findMany({
      where: { type: 'vendor', seller_code: { not: null } },
      select: {
        seller_code: true,
        users: {
          select: {
            email: true,
            password: true,
            released: true,
            acesso_links: {
              where: { finalidade: 'convite', usado_em: null },
              orderBy: { id: 'desc' },
              take: 1,
              select: { expira_em: true },
            },
          },
        },
      },
    });
    return vinculos.map((v) => this.paraAcesso(v.seller_code as number, v.users));
  }

  private paraAcesso(
    codvend: number,
    u: {
      email: string;
      password: string | null;
      released: boolean;
      acesso_links: { expira_em: Date }[];
    },
  ): AcessoVendedor {
    const convite = u.acesso_links[0]?.expira_em ?? null;
    const situacao: SituacaoAcesso = !u.released
      ? 'desativado'
      : u.password
        ? 'ativo'
        : convite
          ? 'convidado'
          : 'sem_acesso';
    // E-mail inventado no vínculo automático antigo não é de ninguém.
    const email = u.email.endsWith('@vendedor.erp') ? null : u.email;
    return { codvend, situacao, email, convite_expira_em: convite?.toISOString() ?? null };
  }

  /**
   * Convida (ou reconvida) o vendedor: cria a conta se preciso, grava o
   * e-mail e manda o link. Um link novo invalida o anterior.
   */
  async convidar(codvend: number, emailBruto: string, adminId: number): Promise<AcessoVendedor> {
    const email = emailBruto.trim().toLowerCase();
    const origem = origemGateway();
    const erp = origem
      ? await this.prisma.erp_vendedores.findFirst({ where: { codvend, origem } })
      : null;
    if (!erp) throw new NotFoundException('Vendedor não encontrado no espelho do ERP.');
    if (erp.removido_no_erp || !erp.ativo) {
      throw new BadRequestException('Vendedor inativo ou removido do ERP: não recebe convite.');
    }

    const vinculo = await this.prisma.user_integrations.findFirst({
      where: { type: 'vendor', seller_code: codvend },
      include: { users: true },
    });
    if (vinculo && !vinculo.users.released) {
      throw new BadRequestException('Acesso desativado: reative antes de convidar.');
    }
    const outro = await this.prisma.users.findUnique({ where: { email } });
    if (outro && outro.id !== vinculo?.user_id) {
      throw new BadRequestException('Este e-mail já é usado por outra conta do B2B.');
    }

    const agora = new Date();
    const meta = { codemp: erp.codemp ?? 1, codtabcalc: 0, source: 'convite' };
    const userId = vinculo
      ? (
          await this.prisma.users.update({
            where: { id: vinculo.user_id },
            data: { email, updated_at: agora },
          })
        ).id
      : (
          await this.prisma.users.create({
            data: {
              name: erp.nome,
              email,
              role: 'vendedor',
              released: true,
              created_at: agora,
              updated_at: agora,
              permissions: {
                create: PERMISSOES_DO_PERFIL.vendedor.map((permission) => ({ permission })),
              },
              user_integrations: {
                create: {
                  type: 'vendor',
                  seller_code: codvend,
                  erp_sync_id: erp.codusu ? String(erp.codusu) : null,
                  meta,
                  created_at: agora,
                  updated_at: agora,
                },
              },
            },
          })
        ).id;

    const conta = await this.prisma.users.findUniqueOrThrow({ where: { id: userId } });
    await this.enviarLink(userId, conta.name, email, 'convite', BigInt(adminId));
    this.logger.log(`Convite enviado ao vendedor ${codvend} por admin ${adminId}`);

    const atual = await this.prisma.users.findUniqueOrThrow({
      where: { id: userId },
      include: {
        acesso_links: {
          where: { finalidade: 'convite', usado_em: null },
          orderBy: { id: 'desc' },
          take: 1,
        },
      },
    });
    return this.paraAcesso(codvend, atual);
  }

  /** Desativa: a conta não entra mais e as sessões abertas caem na hora. */
  async desativar(codvend: number): Promise<AcessoVendedor> {
    const userId = await this.contaDoVendedor(codvend);
    const agora = new Date();
    await this.prisma.$transaction([
      this.prisma.users.update({ where: { id: userId }, data: { released: false, updated_at: agora } }),
      this.prisma.user_sessions.updateMany({
        where: { user_id: userId, ended_at: null },
        data: { ended_at: agora },
      }),
      this.prisma.acesso_links.updateMany({
        where: { user_id: userId, usado_em: null },
        data: { usado_em: agora },
      }),
    ]);
    return this.acessoDe(codvend, userId);
  }

  async reativar(codvend: number): Promise<AcessoVendedor> {
    const userId = await this.contaDoVendedor(codvend);
    await this.prisma.users.update({
      where: { id: userId },
      data: { released: true, updated_at: new Date() },
    });
    return this.acessoDe(codvend, userId);
  }

  private async contaDoVendedor(codvend: number): Promise<bigint> {
    const v = await this.prisma.user_integrations.findFirst({
      where: { type: 'vendor', seller_code: codvend },
      select: { user_id: true },
    });
    if (!v) throw new NotFoundException('Este vendedor ainda não tem acesso ao B2B.');
    return v.user_id;
  }

  private async acessoDe(codvend: number, userId: bigint) {
    const u = await this.prisma.users.findUniqueOrThrow({
      where: { id: userId },
      include: {
        acesso_links: {
          where: { finalidade: 'convite', usado_em: null },
          orderBy: { id: 'desc' },
          take: 1,
        },
      },
    });
    return this.paraAcesso(codvend, u);
  }

  /** Para a página do link: de quem é e para quê. */
  async verLink(token: string): Promise<{ nome: string; email: string; finalidade: Finalidade }> {
    const link = await this.linkValido(token);
    return {
      nome: link.users.name,
      email: link.users.email,
      finalidade: link.finalidade as Finalidade,
    };
  }

  /**
   * Grava a senha pelo link. O link deixa de valer, os outros links da conta
   * também, e as sessões abertas caem (quem redefine pode ter perdido o
   * aparelho).
   */
  async definirSenha(token: string, senha: string): Promise<{ email: string }> {
    const link = await this.linkValido(token);
    const hash = await bcrypt.hash(senha, BCRYPT_ROUNDS);
    const agora = new Date();

    const [marcado] = await this.prisma.$transaction([
      // Condicional: dois envios ao mesmo tempo, só um grava.
      this.prisma.acesso_links.updateMany({
        where: { id: link.id, usado_em: null },
        data: { usado_em: agora },
      }),
      this.prisma.users.update({
        where: { id: link.user_id },
        data: {
          password: hash,
          email_verified_at: link.users.email_verified_at ?? agora,
          updated_at: agora,
        },
      }),
      this.prisma.acesso_links.updateMany({
        where: { user_id: link.user_id, usado_em: null },
        data: { usado_em: agora },
      }),
      this.prisma.user_sessions.updateMany({
        where: { user_id: link.user_id, ended_at: null },
        data: { ended_at: agora },
      }),
    ]);
    if (marcado.count !== 1) throw new BadRequestException(LINK_INVALIDO);

    return { email: link.users.email };
  }

  /**
   * "Esqueci a senha" do vendedor. A resposta é a mesma exista ou não a
   * conta, para não revelar quais e-mails têm acesso.
   */
  async esqueciSenha(emailBruto: string): Promise<{ enviado: true }> {
    const email = emailBruto.trim().toLowerCase();
    const conta = await this.prisma.users.findFirst({
      where: {
        email,
        released: true,
        password: { not: null },
        user_integrations: { some: { type: 'vendor' } },
      },
    });
    if (!conta) return { enviado: true };

    const reserva = await this.mail.reservarIntervaloCodigo(email, 'codigo');
    if (!reserva.permitido) return { enviado: true };

    try {
      await this.enviarLink(conta.id, conta.name, email, 'senha', null);
    } catch (e) {
      this.mail.liberarReservaCodigo(email, reserva.token, 'codigo');
      this.logger.error(`Falha ao enviar a redefinição do vendedor ${conta.id}: ${(e as Error).message}`);
    }
    return { enviado: true };
  }

  private async linkValido(token: string) {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token ?? '')) throw new BadRequestException(LINK_INVALIDO);
    const link = await this.prisma.acesso_links.findUnique({
      where: { token_hash: hashToken(token) },
      include: { users: true },
    });
    if (!link || link.usado_em || link.expira_em.getTime() <= Date.now() || !link.users.released) {
      throw new BadRequestException(LINK_INVALIDO);
    }
    return link;
  }

  /** Cria o link (invalidando os anteriores da mesma finalidade) e envia. */
  private async enviarLink(
    userId: bigint,
    nome: string,
    email: string,
    finalidade: Finalidade,
    criadoPor: bigint | null,
  ) {
    const token = randomBytes(32).toString('base64url');
    const agora = new Date();
    const [, criado] = await this.prisma.$transaction([
      this.prisma.acesso_links.updateMany({
        where: { user_id: userId, finalidade, usado_em: null },
        data: { usado_em: agora },
      }),
      this.prisma.acesso_links.create({
        data: {
          user_id: userId,
          finalidade,
          token_hash: hashToken(token),
          expira_em: new Date(agora.getTime() + VALIDADE[finalidade].ms),
          criado_por: criadoPor,
        },
      }),
    ]);

    const link = `${urlLoja()}/entrar/acesso?token=${token}`;
    try {
      await this.mail.enviarLinkAcesso(email, {
        nome,
        link,
        finalidade,
        validade: VALIDADE[finalidade].texto,
      });
    } catch (e) {
      // Link que ninguém recebeu não fica valendo.
      await this.prisma.acesso_links.delete({ where: { id: criado.id } });
      this.logger.error(`E-mail de ${finalidade} não enviado (user ${userId}): ${(e as Error).message}`);
      throw new BadGatewayException(
        'Não foi possível enviar o e-mail. Confira o servidor de e-mail em Configurações.',
      );
    }
  }
}
