import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginBodyDto, LoginQueryDto, LoginType } from './dto/login.dto';
import {
  Autenticado,
  IgnoraSessao,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { TokenService } from '../../common/auth/token.service';

@ApiTags('auth')
@Controller('gateway')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokens: TokenService,
  ) {}

  // 200, não o 201 padrão do Nest: é o que a API antiga devolvia.
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @IgnoraSessao()
  @ApiOperation({
    summary: 'Login de vendedor (type=seller) ou empresa (type=b2b).',
    description:
      'Vendedor autentica no Sankhya; empresa autentica com senha local. ' +
      'Responde { autorizado, usuario } ou { autorizado: false, motivo }.',
  })
  async login(@Query() query: LoginQueryDto, @Body() body: LoginBodyDto) {
    if (query.type === LoginType.SELLER) {
      if (!body.username?.trim()) {
        throw new BadRequestException({ username: ['O usuário é obrigatório'] });
      }
      return this.authService.loginVendor(body.username.trim(), body.password);
    }

    if (!body.cgc_cpf?.trim()) {
      throw new BadRequestException({ cgc_cpf: ['O CNPJ é obrigatório'] });
    }
    return this.authService.loginCompany(body.cgc_cpf.trim(), body.password);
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
