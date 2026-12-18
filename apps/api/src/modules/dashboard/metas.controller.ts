import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, Matches, Max, Min } from 'class-validator';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { MES_REGEX, MetasService } from './metas.service';

class FiltroMetasDto {
  @ApiPropertyOptional({ example: '2026-12', description: 'Mês (AAAA-MM).' })
  @IsOptional()
  @Matches(MES_REGEX, { message: 'Mês inválido. Use o formato AAAA-MM (ex.: 2026-11).' })
  mes?: string;

  @ApiPropertyOptional({ example: 9 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  codvend?: number;
}

export class MetaValorDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'valor deve ser um número com até 2 casas' })
  @Min(0, { message: 'valor não pode ser negativo' })
  @Max(999_999_999_999.99, { message: 'valor muito alto' })
  valor!: number;
}

/** Metas de venda dos vendedores, cadastradas no B2B (painel administrativo). */
@ApiTags('dashboard')
@ApiBearerAuth()
@Controller('dashboard/metas')
export class MetasController {
  constructor(private readonly metas: MetasService) {}

  @Get()
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_VER)
  @ApiOperation({ summary: 'Metas cadastradas, por mês (mes=AAAA-MM) e/ou vendedor.' })
  async listar(@Query() q: FiltroMetasDto) {
    return this.metas.listar({ mes: q.mes, codvend: q.codvend });
  }

  @Put(':codvend/:mes')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_GERENCIAR)
  @ApiOperation({ summary: 'Grava a meta do vendedor no mês (AAAA-MM).' })
  async definir(
    @Param('codvend', ParseIntPipe) codvend: number,
    @Param('mes') mes: string,
    @Body() body: MetaValorDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.metas.definir(codvend, mes, body.valor, usuario?.id ?? null);
  }

  @Delete(':codvend/:mes')
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_GERENCIAR)
  @ApiOperation({ summary: 'Apaga a meta do vendedor no mês.' })
  async remover(@Param('codvend', ParseIntPipe) codvend: number, @Param('mes') mes: string) {
    return this.metas.remover(codvend, mes);
  }
}
