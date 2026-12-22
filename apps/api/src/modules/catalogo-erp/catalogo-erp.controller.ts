import { Body, Controller, Get, HttpCode, HttpStatus, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, Min } from 'class-validator';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { CatalogoConfigService } from './catalogo-config.service';
import { EspelhoProdutosService } from './espelho-produtos.service';
import { GruposLiberadosService } from './grupos-liberados.service';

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

export class GruposLiberadosDto {
  /** CODGRUPOPROD liberados (cada um com a subárvore). Vazio = regra antiga. */
  @IsArray()
  @ArrayMaxSize(200)
  @IsInt({ each: true, message: 'Use códigos de grupo inteiros' })
  @Min(1, { each: true, message: 'Use códigos de grupo inteiros' })
  grupos!: number[];
}

/**
 * Espelho de produtos e saldo (API Gateway) e as configurações do catálogo
 * que o ERP padrão não tem (locais de venda). O frete da carga offline sai
 * das regras de frete do B2B (/carriers/regras).
 */
@ApiTags('erp')
@ApiBearerAuth()
@Controller('erp/catalogo')
export class CatalogoErpController {
  constructor(
    private readonly espelho: EspelhoProdutosService,
    private readonly config: CatalogoConfigService,
    private readonly grupos: GruposLiberadosService,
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

  @Get('grupos-liberados')
  @RequirePermission(PERMISSOES.ADMIN_CATALOGO_GERENCIAR)
  @ApiOperation({ summary: 'Grupos de produto que a loja mostra (todos: true = regra antiga).' })
  async gruposLiberados() {
    return this.grupos.ver();
  }

  @Put('grupos-liberados')
  @RequirePermission(PERMISSOES.ADMIN_CATALOGO_GERENCIAR)
  @ApiOperation({
    summary: 'Define os grupos liberados (cada um com a subárvore); lista vazia volta à regra antiga. Reaplica no espelho.',
  })
  async salvarGruposLiberados(@Body() body: GruposLiberadosDto) {
    await this.config.salvarGruposLiberados(body.grupos);
    const { removidos } = await this.espelho.aplicarGruposLiberados();
    return { ...(await this.grupos.ver()), removidos };
  }
}
