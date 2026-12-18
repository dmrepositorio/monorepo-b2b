import { Body, Controller, Get, HttpCode, HttpStatus, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { CatalogoConfigService } from './catalogo-config.service';
import { EspelhoProdutosService } from './espelho-produtos.service';

export class SincronizarEspelhoDto {
  /** true força a carga completa dos produtos. */
  @IsOptional()
  @IsBoolean({ message: 'completa deve ser verdadeiro ou falso' })
  completa?: boolean;

  /** true relê o saldo em vez dos produtos. */
  @IsOptional()
  @IsBoolean({ message: 'estoque deve ser verdadeiro ou falso' })
  estoque?: boolean;
}

export class LocaisVendaDto {
  /** CODLOCAL que contam como estoque à venda. Vazio = todos. */
  @IsArray()
  @ArrayMaxSize(1000)
  @IsInt({ each: true, message: 'Use códigos de local inteiros' })
  @Min(0, { each: true, message: 'Use códigos de local inteiros' })
  locais!: number[];
}

export class FaixaFreteDto {
  @IsInt()
  @Min(1)
  codcid!: number;

  @IsNumber()
  @Min(0)
  valor_de!: number;

  @IsNumber()
  @Min(0)
  valor_ate!: number;

  @IsNumber()
  @Min(0)
  frete!: number;
}

export class FreteProprioDto {
  @IsNumber()
  @Min(0)
  minimo_nota!: number;

  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => FaixaFreteDto)
  itens!: FaixaFreteDto[];
}

/**
 * Espelho de produtos e saldo (API Gateway) e as configurações do catálogo
 * que o ERP padrão não tem: locais de venda e tabela de frete próprio.
 */
@ApiTags('erp')
@ApiBearerAuth()
@Controller('erp/catalogo')
export class CatalogoErpController {
  constructor(
    private readonly espelho: EspelhoProdutosService,
    private readonly config: CatalogoConfigService,
  ) {}

  @Get('espelho')
  @RequirePermission(PERMISSOES.ADMIN_CATALOGO_GERENCIAR)
  @ApiOperation({ summary: 'Totais do espelho de produtos e saldo e a última sincronização.' })
  async ver() {
    return this.espelho.ver();
  }

  @Post('espelho')
  @HttpCode(HttpStatus.ACCEPTED)
  @RequirePermission(PERMISSOES.ADMIN_CATALOGO_GERENCIAR)
  @ApiOperation({ summary: 'Sincroniza agora, em segundo plano (completa: true força a carga completa; estoque: true relê o saldo).' })
  async sincronizar(@Body() body: SincronizarEspelhoDto) {
    return this.espelho.iniciar({ completa: body?.completa === true, estoque: body?.estoque === true });
  }

  @Get('locais-venda')
  @RequirePermission(PERMISSOES.ADMIN_CATALOGO_GERENCIAR)
  @ApiOperation({ summary: 'Locais de estoque que contam como à venda (todos: true = todos).' })
  async locais() {
    return this.config.verLocaisVenda();
  }

  @Put('locais-venda')
  @RequirePermission(PERMISSOES.ADMIN_CATALOGO_GERENCIAR)
  @ApiOperation({ summary: 'Define os locais de venda; lista vazia volta para todos.' })
  async salvarLocais(@Body() body: LocaisVendaDto) {
    return this.config.salvarLocaisVenda(body.locais);
  }

  @Get('frete-proprio')
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Tabela de frete da frota própria (carga offline do app).' })
  async frete() {
    return this.config.freteProprio();
  }

  @Put('frete-proprio')
  @RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
  @ApiOperation({ summary: 'Grava a tabela de frete da frota própria.' })
  async salvarFrete(@Body() body: FreteProprioDto) {
    return this.config.salvarFreteProprio(body);
  }
}
