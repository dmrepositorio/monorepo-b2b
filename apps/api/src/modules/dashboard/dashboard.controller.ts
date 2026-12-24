import { BadRequestException, Body, Controller, Get, Optional, Param, ParseIntPipe, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  Allow,
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { DashboardService } from './dashboard.service';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { AcessoService } from '../../common/auth/acesso.service';
import { ExigeRecurso } from '../../common/licenca/recurso.decorator';
import { RECURSOS } from '../../common/licenca/recursos.catalog';
import { META_MAXIMA } from './metas-erp.service';
import { LicencaService } from '../../common/licenca/licenca.service';

function anoValido(ano: number): number {
  if (ano < 2000 || ano > 2100) throw new BadRequestException('Ano inválido');
  return ano;
}

class MetaDto {
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  seller_id!: number;
}

class SellerDashboardDto extends MetaDto {
  @ApiPropertyOptional({
    description:
      'Mês de referência no formato AAAA-MM (últimos 12 meses). Opcional; sem ele retorna o mês corrente.',
    example: '2026-11',
  })
  @IsOptional()
  @Allow()
  mes?: string;
}

class AlteracaoMetaDto {
  @ApiProperty({ description: 'Código do vendedor no Sankhya (CODVEND)' })
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  codvend!: number;

  @ApiProperty({ description: 'Mês, de 1 a 12' })
  @IsInt({ message: 'Mês inválido' })
  @Min(1, { message: 'Mês inválido' })
  @Max(12, { message: 'Mês inválido' })
  mes!: number;

  @ApiProperty({ description: 'Meta do mês em reais. Zero tira a meta.' })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Informe o valor da meta' })
  @Min(0, { message: 'A meta não pode ser negativa' })
  @Max(META_MAXIMA, { message: 'Meta alta demais' })
  valor!: number;

  @ApiProperty({ description: 'Valor que a tela mostrava; se mudou no ERP, responde 409.' })
  @IsNumber({}, { message: 'Falta o valor que a tela mostrava' })
  anterior!: number;
}

class GravarMetasDto {
  @ApiProperty({ type: [AlteracaoMetaDto] })
  @IsArray({ message: 'Informe as metas' })
  @ArrayMinSize(1, { message: 'Nenhuma meta para gravar' })
  @ArrayMaxSize(6000, { message: 'Metas demais de uma vez' })
  @ValidateNested({ each: true })
  @Type(() => AlteracaoMetaDto)
  metas!: AlteracaoMetaDto[];
}

class CompanyDto {
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  customer_id!: number;
}

@ApiTags('dashboard')
@RequirePermission(PERMISSOES.DASHBOARD_VER)
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly dashboardService: DashboardService,
    private readonly acesso: AcessoService,
    @Optional() private readonly licenca?: LicencaService,
  ) {}

  @Get('company')
  @ApiOperation({ summary: 'Painel da empresa: compras, pedidos e crédito.' })
  async company(@Query() query: CompanyDto, @UsuarioLogado() usuario: Sessao) {
    return this.dashboardService.resumoEmpresa(
      await this.acesso.cliente(usuario, query.customer_id),
    );
  }

  @Get('metas/:ano')
  @ExigeRecurso(RECURSOS.METAS)
  @RequirePermission(PERMISSOES.ADMIN_USUARIOS_VER)
  @ApiOperation({ summary: 'Metas dos 12 meses do ano por vendedor, lidas do Sankhya.' })
  async metas(@Param('ano', ParseIntPipe) ano: number) {
    return this.dashboardService.metasDoAno(anoValido(ano));
  }

  @Put('metas/:ano')
  @ExigeRecurso(RECURSOS.METAS)
  @RequirePermission(PERMISSOES.ADMIN_METAS_GERENCIAR)
  @ApiOperation({ summary: 'Grava metas do ano no Sankhya, do mês atual em diante.' })
  async gravarMetas(
    @Param('ano', ParseIntPipe) ano: number,
    @Body() body: GravarMetasDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.dashboardService.gravarMetas(anoValido(ano), body.metas, {
      id: usuario.id,
      nome: usuario.nome || usuario.email,
    });
  }

  @Get('goal')
  @ExigeRecurso(RECURSOS.METAS)
  @ApiOperation({ summary: 'Meta (do Sankhya) e realizado do mês (vendas no ERP).' })
  async goal(@Query() query: MetaDto, @UsuarioLogado() usuario: Sessao) {
    return this.dashboardService.metaDoMes(this.acesso.vendedor(usuario, query.seller_id));
  }

  @Get('seller')
  @ApiOperation({
    summary:
      'Home e relatório do vendedor: meta, visitas agendadas, checkups e follow-ups (aceita mes=AAAA-MM opcional).',
  })
  async seller(
    @Query() query: SellerDashboardDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    const semMeta = this.licenca ? !(await this.licenca.ligado(RECURSOS.METAS)) : false;
    return this.dashboardService.resumoVendedor(
      this.acesso.vendedor(usuario, query.seller_id),
      query.mes,
      { semMeta },
    );
  }
}
