import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { TokenService } from '../../common/auth/token.service';
import {
  Perfil,
  Permissao,
  PERMISSOES_DO_PERFIL,
} from './permissions.catalog';
import {
  CreateAdminUserDto,
  ListAdminUsersDto,
  UpdateAdminUserDto,
} from './dto/admin.dto';

/** Custo do bcrypt. 10 é o mesmo do cadastro de empresa. */
const BCRYPT_ROUNDS = 10;

@Injectable()
export class AdminUserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
  ) {}

  /**
   * Login do painel.
   *
   * Só conta com senha local entra — vendedor puro autentica no Sankhya e não
   * tem hash aqui. Quem for usar o painel precisa de senha definida pelo
   * admin, mesmo que também seja vendedor.
   */
  async login(email: string, senha: string) {
    const conta = await this.prisma.users.findUnique({
      where: { email },
      select: {
        id: true,
        name: true,
        email: true,
        password: true,
        role: true,
        released: true,
        permissions: { select: { permission: true } },
        user_integrations: {
          where: { type: 'vendor' },
          select: { seller_code: true },
          take: 1,
        },
      },
    });

    // Mesma mensagem para e-mail inexistente e senha errada: separar as duas
    // entrega uma lista de e-mails válidos para quem estiver tentando.
    if (!conta?.password || !(await bcrypt.compare(senha, conta.password))) {
      throw new UnauthorizedException('E-mail ou senha inválidos');
    }

    if (!conta.released) {
      throw new UnauthorizedException('Conta bloqueada. Fale com o administrador.');
    }

    const perfil = conta.role as Perfil;
    const codvend = conta.user_integrations[0]?.seller_code ?? null;

    return {
      token: await this.tokens.assinar({ sub: Number(conta.id), perfil, codvend }),
      usuario: {
        id: Number(conta.id),
        nome: conta.name,
        email: conta.email,
        perfil,
        codvend,
        permissoes: conta.permissions.map((p) => p.permission),
      },
    };
  }

  async listar(filtro: ListAdminUsersDto) {
    const busca = filtro.busca?.trim();

    const contas = await this.prisma.users.findMany({
      where: {
        ...(filtro.role ? { role: filtro.role } : {}),
        ...(busca
          ? {
              OR: [
                { name: { contains: busca, mode: 'insensitive' } },
                { email: { contains: busca, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
      take: filtro.limit ?? 100,
      include: {
        permissions: { select: { permission: true } },
        user_integrations: { select: { type: true, seller_code: true } },
      },
    });

    return contas.map((c) => this.formatar(c));
  }

  async porId(id: number) {
    const conta = await this.prisma.users.findUnique({
      where: { id },
      include: {
        permissions: { select: { permission: true } },
        user_integrations: { select: { type: true, seller_code: true } },
      },
    });

    if (!conta) throw new NotFoundException('Usuário não encontrado');

    return this.formatar(conta);
  }

  /**
   * Cria a conta do painel/app.
   *
   * As permissões nascem do perfil quando o painel não manda a lista — é o que
   * faz "criar um vendedor" ser um clique, sem marcar treze caixas na mão.
   */
  async criar(dto: CreateAdminUserDto) {
    const email = dto.email.toLowerCase();

    if (await this.prisma.users.findUnique({ where: { email } })) {
      throw new BadRequestException({ email: ['Já existe conta com este e-mail'] });
    }

    const perfil = dto.role as Perfil;
    const permissoes = (dto.permissoes as Permissao[] | undefined) ??
      PERMISSOES_DO_PERFIL[perfil];

    const agora = new Date();

    const conta = await this.prisma.users.create({
      data: {
        name: dto.name,
        email,
        password: await bcrypt.hash(dto.password, BCRYPT_ROUNDS),
        role: perfil,
        // Conta criada pelo admin já nasce válida: o e-mail dela não passa
        // pelo fluxo de código de verificação, que é do autocadastro B2B.
        email_verified_at: agora,
        released: true,
        created_at: agora,
        updated_at: agora,
        permissions: { create: permissoes.map((permission) => ({ permission })) },
        ...(dto.seller_code
          ? {
              user_integrations: {
                create: {
                  type: 'vendor',
                  seller_code: dto.seller_code,
                  created_at: agora,
                  updated_at: agora,
                },
              },
            }
          : {}),
      },
      include: {
        permissions: { select: { permission: true } },
        user_integrations: { select: { type: true, seller_code: true } },
      },
    });

    return this.formatar(conta);
  }

  async atualizar(id: number, dto: UpdateAdminUserDto) {
    await this.exigir(id);

    if (dto.email) {
      const email = dto.email.toLowerCase();
      const outro = await this.prisma.users.findUnique({ where: { email } });

      if (outro && Number(outro.id) !== id) {
        throw new BadRequestException({
          email: ['Já existe conta com este e-mail'],
        });
      }
    }

    const conta = await this.prisma.users.update({
      where: { id },
      data: {
        ...(dto.name ? { name: dto.name } : {}),
        ...(dto.email ? { email: dto.email.toLowerCase() } : {}),
        ...(dto.role ? { role: dto.role } : {}),
        ...(dto.released === undefined ? {} : { released: dto.released }),
        ...(dto.password
          ? { password: await bcrypt.hash(dto.password, BCRYPT_ROUNDS) }
          : {}),
        updated_at: new Date(),
      },
      include: {
        permissions: { select: { permission: true } },
        user_integrations: { select: { type: true, seller_code: true } },
      },
    });

    return this.formatar(conta);
  }

  /**
   * Troca a lista inteira de permissões.
   *
   * Apaga e regrava em vez de calcular a diferença: a tela manda o estado
   * final dos checkboxes, e comparar aqui daria o mesmo resultado com mais
   * chance de erro. Numa transação para não existir instante sem permissão
   * nenhuma.
   */
  async definirPermissoes(id: number, permissoes: string[]) {
    await this.exigir(id);

    await this.prisma.$transaction([
      this.prisma.user_permissions.deleteMany({ where: { user_id: id } }),
      this.prisma.user_permissions.createMany({
        data: permissoes.map((permission) => ({ user_id: id, permission })),
      }),
    ]);

    return this.porId(id);
  }

  private async exigir(id: number) {
    const existe = await this.prisma.users.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!existe) throw new NotFoundException('Usuário não encontrado');
  }

  private formatar(conta: {
    id: bigint;
    name: string;
    email: string;
    role: string;
    released: boolean;
    password: string | null;
    created_at: Date | null;
    permissions: { permission: string }[];
    user_integrations: { type: string; seller_code: number | null }[];
  }) {
    const vendor = conta.user_integrations.find((i) => i.type === 'vendor');

    return {
      id: Number(conta.id),
      nome: conta.name,
      email: conta.email,
      perfil: conta.role,
      liberado: conta.released,
      // Vendedor sem senha local existe e é normal: ele entra no app pelo
      // Sankhya. O painel mostra isso para o admin saber que essa conta não
      // consegue abrir o painel.
      tem_senha_local: conta.password !== null,
      codvend: vendor?.seller_code ?? null,
      vinculos: conta.user_integrations.map((i) => i.type),
      permissoes: conta.permissions.map((p) => p.permission),
      created_at: conta.created_at?.toISOString() ?? null,
    };
  }
}
