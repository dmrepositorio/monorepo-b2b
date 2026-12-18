import { BadRequestException, Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import { ContasErpService } from '../erp-gateway/contas-erp.service';
import { UserPayloadBuilder } from './user-payload.builder';
import { onlyDigits } from '../../common/utils/documento.util';
import { TokenService } from '../../common/auth/token.service';
import type { Perfil } from '../admin/permissions.catalog';
import type { Sessao } from '../../common/auth/session.decorator';
import { LoginLockoutService } from './login-lockout.service';
import { empresaPadraoErp } from '../erp/erp-config.store';
import { BCRYPT_ROUNDS } from './vendedor-acesso.service';

/** Hash de uma senha que ninguém tem: o bcrypt roda igual quando não há conta. */
const SENHA_FALSA = '$2b$10$KADRiq50kqkD4nBsf8J7I.uw11lh8mkDR0b5H4HGEffaEF9nmLTey';

type LoginResult =
  | { autorizado: false; motivo: string }
  | { autorizado: true; token: string; usuario: Record<string, any> };

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contasErp: ContasErpService,
    private readonly clientesErp: ClientesErpService,
    private readonly payload: UserPayloadBuilder,
    private readonly tokens: TokenService,
    private readonly lockout: LoginLockoutService,
  ) {}

  /**
   * Token da sessão e a lista do que a conta pode ver.
   *
   * As permissões vão junto na resposta para o app montar o menu sem uma
   * segunda chamada; quem realmente bloqueia é o guard, que relê o banco a
   * cada requisição.
   */
  private async abrirSessao(
    userId: bigint,
    codvend: number | null,
    usuario: Record<string, any>,
  ) {
    const conta = await this.prisma.users.findUnique({
      where: { id: userId },
      select: { role: true, permissions: { select: { permission: true } } },
    });

    const perfil = (conta?.role ?? 'vendedor') as Perfil;
    const permissoes = conta?.permissions.map((p) => p.permission) ?? [];
    const completo = { ...usuario, perfil_acesso: perfil, permissoes };

    // O retorno do login fica na sessão: a loja lê de /gateway/sessao em vez
    // de guardar no cookie.
    return {
      token: await this.tokens.assinar(userId, codvend, completo),
      usuario: completo,
    };
  }

  /**
   * Login do vendedor, com a conta do próprio B2B.
   *
   * Entra com o e-mail (ou o usuário do ERP do vínculo antigo) e a senha
   * criada pelo convite, guardada com bcrypt. O Sankhya não é consultado
   * para a senha: a API REST não valida senha de usuário.
   */
  async loginVendor(
    username: string,
    password: string,
    clientIp: string,
  ): Promise<LoginResult> {
    const lockoutKey = LoginLockoutService.vendorKey(username, clientIp);
    this.lockout.assertNotBlocked(lockoutKey);

    const identificador = username.trim();
    const integration = await this.prisma.user_integrations.findFirst({
      where: {
        type: 'vendor',
        OR: [
          { users: { email: { equals: identificador.toLowerCase(), mode: 'insensitive' } } },
          { erp_username: { equals: identificador, mode: 'insensitive' } },
        ],
      },
      include: { users: true },
    });

    const hash = integration?.users?.password;
    // Sem conta, sem senha criada ou senha errada: a mesma resposta, para
    // não revelar quem tem acesso. O bcrypt roda mesmo sem conta, para o
    // tempo de resposta não denunciar.
    const confere = await bcrypt.compare(password, hash ?? SENHA_FALSA);
    if (!integration?.users || !hash || !confere) {
      this.lockout.recordFailure(lockoutKey);
      throw new BadRequestException('Usuário ou senha inválidos');
    }

    if (!integration.users.released) {
      throw new BadRequestException('Acesso desativado. Fale com o administrador do B2B.');
    }

    const meta = (integration.meta ?? {}) as Record<string, any>;
    const codemp = Number(meta.codemp ?? 0);
    const codvend = integration.seller_code ?? 0;
    const erpUsername = integration.erp_username?.toUpperCase() ?? null;

    // Vínculo antigo (por usuário do ERP) continua lendo pelo usuário; o do
    // convite lê pelo vendedor. Os dois pela API Gateway.
    const erp = erpUsername
      ? await this.contasErp.dadosDoUsuario(erpUsername, codemp)
      : await this.contasErp.dadosDoVendedor(codvend);

    const usuario = this.payload.build({
      perfil: 'vendor',
      erp,
      codemp,
      codtabcalc: Number(meta.codtabcalc ?? 0),
      codusuFallback: Number(integration.erp_sync_id ?? 0),
      codvend,
      // Fallback do nomeusu é o NOMEUSU do ERP em caixa alta, não o nome
      // da pessoa — o nome da pessoa só alimenta o nomeusucplt.
      nomeusuFallback: erpUsername ?? integration.users.name,
      nomeFallback: integration.users.name ?? null,
      emailFallback: integration.users.email ?? null,
    });
    // O e-mail de login é o da conta do B2B, não o do ERP.
    usuario.email = integration.users.email;

    // O app lê empresa.cgc/nomefantasia como String não-nulável: sem empresa
    // o login derrubaria o app com TypeError.
    if (!usuario.empresa.cgc) {
      throw new BadRequestException(
        'Empresa do vendedor não encontrada no ERP. Fale com o administrador do B2B.',
      );
    }

    const sessao = await this.abrirSessao(
      integration.user_id,
      integration.seller_code ?? null,
      usuario,
    );

    this.lockout.clear(lockoutKey);

    return { autorizado: true, token: sessao.token, usuario: sessao.usuario };
  }

  /** Vendedor troca a própria senha do B2B, confirmando a atual. */
  async alterarSenhaVendedor(sessao: Sessao, atual: string, nova: string) {
    const conta = await this.contaDoVendedor(sessao);

    if (atual === nova) {
      throw new BadRequestException('A nova senha precisa ser diferente da atual');
    }
    if (!conta.password || !(await bcrypt.compare(atual, conta.password))) {
      throw new BadRequestException('Senha atual incorreta');
    }

    await this.prisma.users.update({
      where: { id: conta.id },
      data: { password: await bcrypt.hash(nova, BCRYPT_ROUNDS), updated_at: new Date() },
    });

    return { alterada: true };
  }

  /**
   * Troca o e-mail do vendedor, que é também o login dele. O ERP não muda.
   */
  async alterarEmailVendedor(sessao: Sessao, email: string) {
    const conta = await this.contaDoVendedor(sessao);
    const novo = email.trim().toLowerCase();

    const emUso = await this.prisma.users.findUnique({ where: { email: novo } });
    if (emUso && emUso.id !== conta.id) {
      throw new BadRequestException('Este e-mail já é usado por outra conta do B2B');
    }

    await this.prisma.users.update({
      where: { id: conta.id },
      data: { email: novo, updated_at: new Date() },
    });

    await this.tokens.gravarDados(sessao.sid, 'email', novo);

    return { email: novo };
  }

  /** Conta do vendedor logado; outra sessão não troca senha nem e-mail aqui. */
  private async contaDoVendedor(sessao: Sessao) {
    const conta = await this.prisma.users.findFirst({
      where: { id: BigInt(sessao.id), user_integrations: { some: { type: 'vendor' } } },
    });
    if (!conta) {
      throw new BadRequestException('Só o vendedor troca senha e e-mail por aqui');
    }
    return conta;
  }

  /**
   * Login da empresa (B2B).
   *
   * A conta é local: senha bcrypt na tabela `users`. Os dados cadastrais e o
   * vendedor de atendimento continuam vindo do Sankhya, pela API Gateway.
   */
  async loginCompany(
    cgcCpf: string,
    password: string,
    clientIp: string,
  ): Promise<LoginResult> {
    const documento = onlyDigits(cgcCpf);
    const lockoutKey = LoginLockoutService.companyKey(documento, clientIp);
    this.lockout.assertNotBlocked(lockoutKey);

    const integration = await this.prisma.user_integrations.findFirst({
      where: { type: 'company', users: { documento } },
      include: { users: true },
    });

    // A antiga distinguia "não é parceiro no ERP" de "é parceiro mas não tem
    // conta". As mensagens são diferentes na tela, então vale a consulta extra.
    if (!integration?.users?.password) {
      this.lockout.recordFailure(lockoutKey);
      const parceiro = await this.contasErp.clienteAtivoPorDocumento(documento);
      throw new BadRequestException(
        parceiro ? 'Usuário não cadastrado' : 'Cliente não cadastrado',
      );
    }

    const user = integration.users;
    const passwordHash = user.password as string;

    if (!user.email_verified_at) {
      return {
        autorizado: false,
        motivo:
          'Usuário não verificado. Verifique a caixa de entrada do seu e-mail ou reenvie o código de verificação',
      };
    }

    if (!user.released) {
      throw new BadRequestException(
        'Conta existente mas pendente de liberação. Aguarde até que você seja liberado.',
      );
    }

    if (!(await bcrypt.compare(password, passwordHash))) {
      this.lockout.recordFailure(lockoutKey);
      throw new BadRequestException('Usuário ou senha inválidos');
    }

    const codparc = Number(integration.erp_sync_id ?? 0);
    const parceiro = await this.clientesErp.porCodigo(codparc);

    // `||` e não `??`: o TGFPAR guarda CODVEND = 0 para milhares de clientes,
    // e zero precisa cair no vendedor de atendimento, não valer como vínculo.
    const codvend =
      Number(parceiro?.codvend) ||
      integration.seller_code ||
      (await this.contasErp.vendedorPadrao()) ||
      0;

    if (!codvend) {
      throw new BadRequestException('Nenhum vendedor encontrado para atendimento');
    }

    // A empresa herda empresa/centro de custo do vendedor que a atende.
    const vendorIntegration = await this.prisma.user_integrations.findFirst({
      where: { type: 'vendor', seller_code: codvend },
    });

    const vendorMeta = (vendorIntegration?.meta ?? {}) as Record<string, any>;
    const erp = await this.contasErp.dadosDoVendedor(codvend);

    // O app lê empresa.nomefantasia/razaosocial/cgc como String não-nulável:
    // devolver null aqui derruba o login com TypeError, sem mensagem. A antiga
    // abortava antes, com 400.
    if (!erp?.cgc) {
      throw new BadRequestException('Vendedor não encontrado para o cliente');
    }

    const usuario = this.payload.build({
      perfil: 'company',
      erp,
      // Cai na empresa padrão quando o vínculo não diz qual é.
      //
      // No B2B o CODEMP vem do `meta` do vendedor atribuído ao cliente, e esse
      // meta só existe para quem foi semeado à mão — quase toda conta PJ
      // recebia 0. O front repassa esse valor para `/api/products`, que exige
      // `@Min(1)`: o catálogo respondia 412 e a home logada aparecia vazia.
      codemp: Number(vendorMeta.codemp ?? 0) || empresaPadrao(),
      codtabcalc: Number(vendorMeta.codtabcalc ?? 0),
      codusuFallback: Number(vendorIntegration?.erp_sync_id ?? 0),
      codvend,
      nomeusuFallback: null,
      nomeFallback: parceiro?.nomeparc ?? user.name,
      emailFallback: parceiro?.email ?? user.email,
    });

    // No B2B os dados do parceiro sobrescrevem os do vendedor, como na antiga.
    usuario.nomeusu = this.payload.titleCase(parceiro?.nomeparc) ?? user.name;
    usuario.nomeusucplt = parceiro?.razaosocial ?? user.name;
    usuario.email = parceiro?.email ?? user.email;
    usuario.customer = this.payload.formatCustomer(parceiro);

    const sessao = await this.abrirSessao(integration.user_id, codvend, usuario);

    this.lockout.clear(lockoutKey);

    return { autorizado: true, token: sessao.token, usuario: sessao.usuario };
  }
}

/** Empresa usada quando o vínculo não define uma. Mesma do catálogo público. */
function empresaPadrao(): number {
  return empresaPadraoErp();
}
