import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { UserService } from './user.service';
import { RegisterScanDetector } from './register-scan-detector.service';
import { ChangePasswordDto, RegisterUserDto, VerifyCodeDto } from './dto/user.dto';
import { Autenticado } from '../../common/auth/session.decorator';
import { resolveClientIp } from '../../common/throttle/client-ip.util';
import {
  getUserExistsThrottleLimit,
  getUserExistsThrottleTtlMs,
  getUserRegisterThrottleLimit,
  getUserRegisterThrottleTtlMs,
  getUserPasswordRedefineThrottleLimit,
  getUserPasswordRedefineThrottleTtlMs,
  getUserRegenerateThrottleLimit,
  getUserRegenerateThrottleTtlMs,
} from '../../common/throttle/throttle-config.util';
import { ExigeRecurso } from '../../common/licenca/recurso.decorator';
import { RECURSOS } from '../../common/licenca/recursos.catalog';

@ApiTags('user')
@Controller('user')
export class UserController {
  constructor(
    private readonly userService: UserService,
    private readonly scanDetector: RegisterScanDetector,
  ) {}

  @Get('exists/:cpfCnpj')
  @Autenticado()
  @ApiBearerAuth()
  @Throttle({
    default: {
      limit: () => getUserExistsThrottleLimit(),
      ttl: () => getUserExistsThrottleTtlMs(),
    },
  })
  @ApiOperation({ summary: 'Verifica se a empresa já tem conta (exige login).' })
  async exists(@Param('cpfCnpj') cpfCnpj: string) {
    if (await this.userService.exists(cpfCnpj)) {
      return { detalhes: 'Usuário já cadastrado. Faça login para acessar o APP' };
    }
    throw new NotFoundException('Usuário não encontrado');
  }

  // 200, não o 201 padrão do Nest: é o que a API antiga devolvia (e o app exige 200/230).
  // Limite por IP para conter varredura de CNPJs no cadastro anônimo (B2B-16).
  @Post()
  @ExigeRecurso(RECURSOS.ACESSO_CLIENTE)
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: () => getUserRegisterThrottleLimit(),
      ttl: () => getUserRegisterThrottleTtlMs(),
    },
  })
  @ApiOperation({ summary: 'Cadastra a conta B2B da empresa (CNPJ).' })
  async register(@Req() req: Request, @Body() dto: RegisterUserDto) {
    this.scanDetector.registrar(resolveClientIp(req), dto.cgc_cpf);
    return {
      detalhes: await this.userService.register(
        dto.cgc_cpf,
        dto.password,
        dto.cadastro,
      ),
    };
  }

  // A API antiga não tinha throttle aqui: o código tem só 10^6 combinações
  // e /verify permitia força bruta ilimitada.
  @Put('verify')
  @ExigeRecurso(RECURSOS.ACESSO_CLIENTE)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Confirma o e-mail com o código de 6 dígitos.' })
  async verify(@Body() dto: VerifyCodeDto) {
    await this.userService.verifyCode(dto.cgc_cpf, dto.code);
    return { detalhes: 'Usuário verificado com sucesso' };
  }

  @Put('regenerate/:cpfCnpj')
  @Throttle({
    default: {
      limit: () => getUserRegenerateThrottleLimit(),
      ttl: () => getUserRegenerateThrottleTtlMs(),
    },
  })
  @ApiOperation({ summary: 'Reenvia o código de verificação.' })
  async regenerate(@Param('cpfCnpj') cpfCnpj: string) {
    return { detalhes: await this.userService.regenerateCode(cpfCnpj) };
  }

  // O segmento se chama `id` por compatibilidade com o app, mas o valor é o
  // CNPJ — a resposta devolve o próprio CNPJ em `usuario` (compatível como
  // inteiro com o app Flutter e a loja), nunca o id interno.
  @Post('password/redefine/:id')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: () => getUserPasswordRedefineThrottleLimit(),
      ttl: () => getUserPasswordRedefineThrottleTtlMs(),
    },
  })
  @ApiOperation({ summary: 'Solicita a redefinição de senha (envia código).' })
  async redefinePassword(@Param('id') cpfCnpj: string) {
    return this.userService.redefinePassword(cpfCnpj);
  }

  @Put('password/change/:id')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Conclui a troca de senha com o código.' })
  async changePassword(@Param('id') id: string, @Body() dto: ChangePasswordDto) {
    await this.userService.changePassword(id, dto.code, dto.password);
    return { detalhes: 'Senha redefinida com sucesso' };
  }
}
