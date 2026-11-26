import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { AcessoService } from '../../common/auth/acesso.service';
import { PERMISSOES } from '../admin/permissions.catalog';
import { CheckoutService } from './checkout.service';
import { CreateCheckoutDto } from './dto/checkout.dto';

class ListCheckoutsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number;
}

/**
 * Check-out de visita: o vendedor registra a saída do cliente com relato livre.
 * Salvo apenas localmente no Postgres.
 */
@ApiTags('checkouts')
@Controller('checkouts')
export class CheckoutController {
  constructor(
    private readonly checkoutService: CheckoutService,
    private readonly acesso: AcessoService,
  ) {}

  @Post()
  @RequirePermission(PERMISSOES.CHECKIN_REGISTRAR)
  // 200 e não o 201 padrão do Nest: o RestClient do app trata qualquer outro
  // código como erro.
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Registra o check-out da visita localmente no Postgres (dados do cliente, data/hora e relato livre).',
  })
  async registrar(
    @Body() body: CreateCheckoutDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    const codvend = this.acesso.vendedor(usuario, body.codvend);
    await this.acesso.exigirCliente(usuario, body.codparc);
    return this.checkoutService.registrar({ ...body, codvend }, usuario.nome);
  }

  @Get('seller/:codvend')
  @RequirePermission(PERMISSOES.CHECKIN_VER)
  @ApiOperation({ summary: 'Histórico de check-outs do vendedor.' })
  async doVendedor(
    @Param('codvend', ParseIntPipe) codvend: number,
    @Query() query: ListCheckoutsDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.checkoutService.doVendedor(
      this.acesso.vendedor(usuario, codvend),
      query.limit,
    );
  }
}
