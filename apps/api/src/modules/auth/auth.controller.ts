import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
  Req,
  Optional,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { Throttle } from '@nestjs/throttler';
import { LoginBodyDto, LoginQueryDto, LoginType } from './dto/login.dto';
import { AlterarEmailDto, AlterarSenhaDto } from './dto/perfil.dto';
import {
  Autenticado,
  IgnoraSessao,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { TokenService } from '../../common/auth/token.service';
import {
  getLoginThrottleLimit,
  getLoginThrottleTtlMs,
} from '../../common/throttle/throttle-config.util';
import { resolveClientIp } from '../../common/throttle/client-ip.util';
import { LicencaService } from '../../common/licenca/licenca.service';
import { RECURSOS } from '../../common/licenca/recursos.catalog';

@ApiTags('auth')
@Controller('gateway')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokens: TokenService,
    @Optional() private readonly licenca?: LicencaService,
  ) {}

  // 200, não o 201 padrão do Nest: é o que a API antiga devolvia.
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @IgnoraSessao()
  @Throttle({
    default: {
      limit: () => getLoginThrottleLimit(),
      ttl: () => getLoginThrottleTtlMs(),
    },
  })
  @ApiOperation({
    summary: 'Login de vendedor (type=seller) ou empresa (type=b2b).',
    description:
      'Vendedor entra com e-mail e senha do B2B; empresa com CNPJ e senha. ' +
      'Responde { autorizado, usuario } ou { autorizado: false, motivo }.',
  })
  async login(
    @Req() req: Request,
    @Query() query: LoginQueryDto,
    @Body() body: LoginBodyDto,
  ) {
    const clientIp = resolveClientIp(req);
    // O tipo de login diz qual acesso a instância precisa ter liberado.
    await this.licenca?.exigir(
      query.type === LoginType.SELLER ? RECURSOS.ACESSO_VENDEDOR : RECURSOS.ACESSO_CLIENTE,
    );

    if (query.type === LoginType.SELLER) {
      if (!body.username?.trim()) {
        throw new BadRequestException({ username: ['O usuário é obrigatório'] });
      }
      return this.authService.loginVendor(
        body.username.trim(),
        body.password,
        clientIp,
      );
    }

    if (!body.cgc_cpf?.trim()) {
      throw new BadRequestException({ cgc_cpf: ['O CNPJ é obrigatório'] });
    }
    return this.authService.loginCompany(
      body.cgc_cpf.trim(),
      body.password,
      clientIp,
    );
  }

  /**
   * O que a sessão atual pode.
   *
   * O login já devolve a mesma lista; esta rota existe para o app reconferir
   * sem pedir a senha de novo — permissão muda no painel a qualquer momento,
   * e a sessão dura o dia todo.
   */
  @Get('me')
  @Autenticado()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sessão atual e as permissões dela.' })
  me(@UsuarioLogado() usuario: Sessao) {
    return usuario;
  }

  /**
   * O retorno do login guardado na sessão, com o cliente que o vendedor está
   * atendendo. É o que a loja guardava no cookie; agora o browser só tem o
   * token, e estes dados vêm daqui.
   */
  @Get('sessao')
  @Autenticado()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Dados do login da sessão atual.' })
  async sessao(@UsuarioLogado() usuario: Sessao) {
    return (await this.tokens.dados(usuario.sid)) ?? {};
  }

  /** Vendedor troca a própria senha do B2B (web e app). */
  @Patch('perfil/senha')
  @Autenticado()
  @ApiBearerAuth()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Troca a senha do vendedor.' })
  async alterarSenha(@UsuarioLogado() usuario: Sessao, @Body() dto: AlterarSenhaDto) {
    return this.authService.alterarSenhaVendedor(usuario, dto.senha_atual, dto.nova_senha);
  }

  /** Vendedor troca o próprio e-mail, que é o login dele (web e app). */
  @Patch('perfil/email')
  @Autenticado()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Troca o e-mail (login) do vendedor.' })
  async alterarEmail(@UsuarioLogado() usuario: Sessao, @Body() dto: AlterarEmailDto) {
    return this.authService.alterarEmailVendedor(usuario, dto.email);
  }

  /** Encerra a sessão no servidor: o mesmo token passa a responder 401. */
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @Autenticado()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Encerra a sessão atual.' })
  async logout(@UsuarioLogado() usuario: Sessao) {
    await this.tokens.encerrar(usuario.sid);
    return { encerrada: true };
  }
}
