import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginBodyDto, LoginQueryDto, LoginType } from './dto/login.dto';

@ApiTags('auth')
@Controller('gateway')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // 200, não o 201 padrão do Nest: é o que a API antiga devolvia.
  @Post('login')
  @HttpCode(HttpStatus.OK)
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
}
