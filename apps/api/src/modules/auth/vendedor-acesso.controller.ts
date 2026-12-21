import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  IgnoraSessao,
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { VendedorAcessoService } from './vendedor-acesso.service';
import { ConviteDto, DefinirSenhaDto, EsqueciSenhaDto } from './dto/acesso.dto';
import { ExigeRecurso } from '../../common/licenca/recurso.decorator';
import { RECURSOS } from '../../common/licenca/recursos.catalog';

/** Painel: convite, desativação e situação do acesso dos vendedores. */
@ApiTags('auth')
@ApiBearerAuth()
@Controller('vendedores')
export class VendedorAcessoAdminController {
  constructor(private readonly acesso: VendedorAcessoService) {}

  @Get('acessos')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_VER)
  @ApiOperation({ summary: 'Situação do acesso de cada vendedor com conta no B2B.' })
  acessos() {
    return this.acesso.acessos();
  }

  @Post(':codvend/convite')
  @ExigeRecurso(RECURSOS.ACESSO_VENDEDOR)
  @HttpCode(HttpStatus.OK)
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_GERENCIAR)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Envia (ou reenvia) o convite por e-mail.' })
  convidar(
    @Param('codvend', ParseIntPipe) codvend: number,
    @Body() dto: ConviteDto,
    @UsuarioLogado() admin: Sessao,
  ) {
    return this.acesso.convidar(codvend, dto.email, admin.id);
  }

  @Post(':codvend/desativar')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_GERENCIAR)
  @ApiOperation({ summary: 'Desativa o acesso e derruba as sessões abertas.' })
  desativar(@Param('codvend', ParseIntPipe) codvend: number) {
    return this.acesso.desativar(codvend);
  }

  @Post(':codvend/reativar')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_GERENCIAR)
  @ApiOperation({ summary: 'Reativa o acesso.' })
  reativar(@Param('codvend', ParseIntPipe) codvend: number) {
    return this.acesso.reativar(codvend);
  }
}

/** Loja: página do link (convite ou redefinição) e "esqueci a senha". */
@ApiTags('auth')
@Controller('gateway')
export class VendedorAcessoController {
  constructor(private readonly acesso: VendedorAcessoService) {}

  @Get('acesso/:token')
  @ExigeRecurso(RECURSOS.ACESSO_VENDEDOR)
  @IgnoraSessao()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'De quem é o link de acesso e para quê.' })
  ver(@Param('token') token: string) {
    return this.acesso.verLink(token);
  }

  @Post('acesso/:token')
  @ExigeRecurso(RECURSOS.ACESSO_VENDEDOR)
  @HttpCode(HttpStatus.OK)
  @IgnoraSessao()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Cria ou redefine a senha do vendedor pelo link.' })
  definir(@Param('token') token: string, @Body() dto: DefinirSenhaDto) {
    return this.acesso.definirSenha(token, dto.senha);
  }

  @Post('senha/esqueci')
  @HttpCode(HttpStatus.OK)
  @IgnoraSessao()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Manda o link de redefinição ao vendedor (resposta sempre igual).' })
  esqueci(@Body() dto: EsqueciSenhaDto) {
    return this.acesso.esqueciSenha(dto.email);
  }
}
