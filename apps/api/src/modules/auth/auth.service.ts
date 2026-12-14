import { BadRequestException, Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaService } from '../sankhya/sankhya.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { UserPayloadBuilder } from './user-payload.builder';
import { onlyDigits } from '../../common/utils/documento.util';
import { TokenService } from '../../common/auth/token.service';
import { PERMISSOES_DO_PERFIL, type Perfil } from '../admin/permissions.catalog';
import type { Sessao } from '../../common/auth/session.decorator';
import { LoginLockoutService } from './login-lockout.service';
import { empresaPadraoErp } from '../erp/erp-config.store';

type LoginResult =
  | { autorizado: false; motivo: string }
  | { autorizado: true; token: string; usuario: Record<string, any> };

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sankhya: SankhyaService,
    private readonly sankhyaRepo: SankhyaRepository,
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
   * Login do vendedor.
   *
   * A senha é validada no Sankhya (MobileLoginSP.login) — o ERP é a fonte de
   * verdade. O vínculo CODVEND/CODEMP vem de user_integrations, porque o
   * TSIUSU da Social traz CODVEND = 0 e CODEMP nulo.
   */
  async loginVendor(
    username: string,
    password: string,
    clientIp: string,
  ): Promise<LoginResult> {
    const lockoutKey = LoginLockoutService.vendorKey(username, clientIp);
    this.lockout.assertNotBlocked(lockoutKey);

    const { session, invalidCredentials, motivo } = await this.sankhya.login(
      username,
      password,
    );

    if (invalidCredentials) {
      this.lockout.recordFailure(lockoutKey);
      // Senha errada continua genérica; outra recusa (licença, bloqueio,
      // senha expirada) mostra o texto do Sankhya, que é o que resolve.
      const deSenha = !motivo || /senha|inv[áa]lid|incorret|n[ãa]o encontrad/i.test(motivo);
      throw new BadRequestException(
        deSenha ? 'Usuário ou senha inválidos' : `O ERP recusou o login: ${motivo}`,
      );
    }

    // Sem sessão e sem recusa explícita: o ERP não respondeu como esperado.
    // A API antiga devolvia autorizado:false aqui, não exceção.
    if (!session) {
      return { autorizado: false, motivo: 'Login não autorizado' };
    }

    // A senha está validada; daqui em diante tudo vai pelo usuário técnico.
    // A sessão do vendedor no ERP só seguraria licença.
    this.sankhya.liberarLicenca(session, username);

    const integration =
      (await this.prisma.user_integrations.findFirst({
        where: {
          type: 'vendor',
          erp_username: { equals: username, mode: 'insensitive' },
        },
        include: { users: true },
      })) ?? (await this.vincularVendedor(username));

    if (!integration) {
      throw new BadRequestException(
        'Usuário autenticado, mas sem vínculo de vendedor cadastrado',
      );
    }

    const meta = (integration.meta ?? {}) as Record<string, any>;
    const codemp = Number(meta.codemp ?? 0);
    const erpUsername = (integration.erp_username ?? username).toUpperCase();

    const erp = await this.sankhyaRepo.findVendorErpData(erpUsername, codemp);

    const usuario = this.payload.build({
      perfil: 'vendor',
      erp,
      codemp,
      codtabcalc: Number(meta.codtabcalc ?? 0),
      codusuFallback: Number(integration.erp_sync_id ?? 0),
      codvend: integration.seller_code ?? 0,
      // Fallback do nomeusu é o NOMEUSU do ERP em caixa alta, não o nome
      // da pessoa — o nome da pessoa só alimenta o nomeusucplt.
      nomeusuFallback: erpUsername,
      nomeFallback: integration.users?.name ?? null,
      emailFallback: integration.users?.email ?? null,
    });

    const sessao = await this.abrirSessao(
      integration.user_id,
      integration.seller_code ?? null,
      usuario,
    );

    this.lockout.clear(lockoutKey);

    return { autorizado: true, token: sessao.token, usuario: sessao.usuario };
  }

  /**
   * Troca a senha do vendedor no Sankhya — é lá que ela mora, o B2B não
   * guarda senha de vendedor.
   *
   * A senha atual é conferida com um login de verdade no ERP. A nova vai pelo
   * CRUD do `Usuario` (TSIUSU.INTERNO): o Sankhya criptografa e aplica a
   * política de senha dele (mínimo, números, sequência, repetição), e a
   * recusa volta com o texto do próprio Sankhya. Testado na homologação:
   * depois da troca a senha nova entra e a antiga é recusada.
   */
  async alterarSenhaVendedor(sessao: Sessao, atual: string, nova: string) {
    const { nomeusu, codusu } = await this.vendedorDaSessao(sessao);

    if (atual === nova) {
      throw new BadRequestException('A nova senha precisa ser diferente da atual');
    }

    const { session, invalidCredentials } = await this.sankhya.login(nomeusu, atual);
    if (session) this.sankhya.liberarLicenca(session, nomeusu);
    if (invalidCredentials || !session) {
      throw new BadRequestException('Senha atual incorreta');
    }

    await this.sankhya.saveRecord('Usuario', { INTERNO: nova }, { CODUSU: codusu });

    return { alterada: true };
  }

  /**
   * Troca o e-mail do vendedor no Sankhya (TSIUSU.EMAIL, de onde o login
   * lê) e no B2B. A sessão aberta passa a mostrar o e-mail novo na hora.
   *
   * `users.email` é único: se outra conta já usa o e-mail, só o ERP muda —
   * o e-mail do B2B é só o identificador local da conta do vendedor.
   */
  async alterarEmailVendedor(sessao: Sessao, email: string) {
    const { codusu } = await this.vendedorDaSessao(sessao);
    const novo = email.trim().toLowerCase();

    await this.sankhya.saveRecord('Usuario', { EMAIL: novo }, { CODUSU: codusu });

    const emUso = await this.prisma.users.findUnique({ where: { email: novo } });
    if (!emUso) {
      await this.prisma.users.update({
        where: { id: BigInt(sessao.id) },
        data: { email: novo, updated_at: new Date() },
      });
    }

    await this.tokens.gravarDados(sessao.sid, 'email', novo);

    return { email: novo };
  }

  /** NOMEUSU e CODUSU do vendedor logado; outra sessão não troca nada no ERP. */
  private async vendedorDaSessao(sessao: Sessao) {
    const dados = await this.tokens.dados(sessao.sid);
    const nomeusu = String(dados?.nomeusu ?? '').trim();
    const codusu = Number(dados?.codusu ?? 0);

    if (dados?.perfil?.perfil_valor !== 'V' || !nomeusu || !codusu) {
      throw new BadRequestException(
        'Só o vendedor troca senha e e-mail por aqui; a senha dele é a do ERP',
      );
    }

    return { nomeusu, codusu };
  }

  /**
   * Cria o vínculo do vendedor no primeiro login.
   *
   * Antes só entrava quem tinha linha semeada à mão em user_integrations; agora
   * basta o usuário do ERP ter CODVEND de um vendedor ativo. Se o admin já criou
   * a conta com esse CODVEND (sem erp_username), reaproveita ela.
   */
  private async vincularVendedor(username: string) {
    const vendedor = await this.sankhyaRepo.findVendedorDoUsuario(username);
    if (!vendedor) return null;

    const erpUsername = username.toUpperCase();
    const meta = { codemp: Number(vendedor.codemp ?? 1), codtabcalc: 0, source: 'login' };
    const agora = new Date();

    const doAdmin = await this.prisma.user_integrations.findFirst({
      where: { type: 'vendor', seller_code: vendedor.codvend, erp_username: null },
    });

    if (doAdmin) {
      return this.prisma.user_integrations.update({
        where: { id: doAdmin.id },
        data: { erp_username: erpUsername, meta, updated_at: agora },
        include: { users: true },
      });
    }

    // users.email é obrigatório e único; o e-mail do TSIUSU muitas vezes é
    // repetido ou de mentira ("email@email.com").
    const emailErp = vendedor.email?.trim().toLowerCase();
    const emailLivre =
      emailErp &&
      !(await this.prisma.users.findUnique({ where: { email: emailErp } }));
    const email = emailLivre ? emailErp : `${username.toLowerCase()}@vendedor.erp`;

    const conta = await this.prisma.users.create({
      data: {
        name: vendedor.nome?.trim() || erpUsername,
        email,
        role: 'vendedor',
        email_verified_at: agora,
        released: true,
        created_at: agora,
        updated_at: agora,
        permissions: {
          create: PERMISSOES_DO_PERFIL.vendedor.map((permission) => ({ permission })),
        },
        user_integrations: {
          create: {
            type: 'vendor',
            seller_code: vendedor.codvend,
            erp_username: erpUsername,
            meta,
            created_at: agora,
            updated_at: agora,
          },
        },
      },
      include: { user_integrations: { include: { users: true } } },
    });

    return conta.user_integrations[0];
  }

  /**
   * Login da empresa (B2B).
   *
   * A conta é local: senha bcrypt na tabela `users`. Os dados cadastrais e o
   * vendedor de atendimento continuam vindo do Sankhya (TGFPAR/TGFVEN).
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
      const parceiro = await this.sankhyaRepo.findParceiroByDocumento(documento);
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
    const parceiro = await this.sankhyaRepo.findParceiroByCodparc(codparc);

    // `||` e não `??`: o TGFPAR guarda CODVEND = 0 para milhares de clientes,
    // e zero precisa cair no vendedor de atendimento, não valer como vínculo.
    const codvend =
      Number(parceiro?.codvend) ||
      integration.seller_code ||
      (await this.sankhyaRepo.findFallbackSeller())?.codvend ||
      0;

    if (!codvend) {
      throw new BadRequestException('Nenhum vendedor encontrado para atendimento');
    }

    // A empresa herda empresa/centro de custo do vendedor que a atende.
    const vendorIntegration = await this.prisma.user_integrations.findFirst({
      where: { type: 'vendor', seller_code: codvend },
    });

    const vendorMeta = (vendorIntegration?.meta ?? {}) as Record<string, any>;
    const erp = await this.sankhyaRepo.findErpDataBySeller(codvend);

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
