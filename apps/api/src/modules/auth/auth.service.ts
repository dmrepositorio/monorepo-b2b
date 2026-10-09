import { BadRequestException, Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { SankhyaService } from '../sankhya/sankhya.service';
import { SankhyaRepository } from '../sankhya/sankhya.repository';
import { UserPayloadBuilder } from './user-payload.builder';
import { onlyDigits } from '../../common/utils/documento.util';
import { TokenService } from '../../common/auth/token.service';
import type { Perfil } from '../admin/permissions.catalog';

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
  ) {}

  /**
   * Token da sessão e a lista do que a conta pode ver.
   *
   * As permissões vão junto na resposta para o app montar o menu sem uma
   * segunda chamada; quem realmente bloqueia é o guard, que relê o banco a
   * cada requisição.
   */
  private async abrirSessao(userId: bigint, codvend: number | null) {
    const conta = await this.prisma.users.findUnique({
      where: { id: userId },
      select: { role: true, permissions: { select: { permission: true } } },
    });

    const perfil = (conta?.role ?? 'vendedor') as Perfil;

    return {
      token: this.tokens.assinar({ sub: Number(userId), perfil, codvend }),
      perfil,
      permissoes: conta?.permissions.map((p) => p.permission) ?? [],
    };
  }

  /**
   * Login do vendedor.
   *
   * A senha é validada no Sankhya (MobileLoginSP.login) — o ERP é a fonte de
   * verdade. O vínculo CODVEND/CODEMP vem de user_integrations, porque o
   * TSIUSU da Social traz CODVEND = 0 e CODEMP nulo.
   */
  async loginVendor(username: string, password: string): Promise<LoginResult> {
    const { session, invalidCredentials } = await this.sankhya.login(
      username,
      password,
    );

    if (invalidCredentials) {
      throw new BadRequestException('Usuário ou senha inválidos');
    }

    // Sem sessão e sem recusa explícita: o ERP não respondeu como esperado.
    // A API antiga devolvia autorizado:false aqui, não exceção.
    if (!session) {
      return { autorizado: false, motivo: 'Login não autorizado' };
    }

    const integration = await this.prisma.user_integrations.findFirst({
      where: {
        type: 'vendor',
        erp_username: { equals: username, mode: 'insensitive' },
      },
      include: { users: true },
    });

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
    );

    return {
      autorizado: true,
      token: sessao.token,
      usuario: {
        ...usuario,
        perfil_acesso: sessao.perfil,
        permissoes: sessao.permissoes,
      },
    };
  }

  /**
   * Login da empresa (B2B).
   *
   * A conta é local: senha bcrypt na tabela `users`. Os dados cadastrais e o
   * vendedor de atendimento continuam vindo do Sankhya (TGFPAR/TGFVEN).
   */
  async loginCompany(cgcCpf: string, password: string): Promise<LoginResult> {
    const documento = onlyDigits(cgcCpf);

    const integration = await this.prisma.user_integrations.findFirst({
      where: { type: 'company', users: { documento } },
      include: { users: true },
    });

    // A antiga distinguia "não é parceiro no ERP" de "é parceiro mas não tem
    // conta". As mensagens são diferentes na tela, então vale a consulta extra.
    if (!integration?.users?.password) {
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

    const sessao = await this.abrirSessao(integration.user_id, codvend);

    return {
      autorizado: true,
      token: sessao.token,
      usuario: {
        ...usuario,
        perfil_acesso: sessao.perfil,
        permissoes: sessao.permissoes,
      },
    };
  }
}

/** Empresa usada quando o vínculo não define uma. Mesma do catálogo público. */
function empresaPadrao(): number {
  return Number(process.env.EMPRESA_PADRAO_CODEMP ?? 1);
}
