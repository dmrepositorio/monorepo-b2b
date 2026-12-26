import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { CatalogoConfigService } from './catalogo-config.service';
import { EscopoCarga } from './carga-produtos.service';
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

  /** Carga avulsa de um produto. */
  @IsOptional()
  @IsInt({ message: 'codprod deve ser inteiro' })
  @Min(1, { message: 'codprod deve ser inteiro' })
  codprod?: number;

  /** Carga avulsa de um grupo (com a subárvore). */
  @IsOptional()
  @IsInt({ message: 'codgrupoprod deve ser inteiro' })
  @Min(1, { message: 'codgrupoprod deve ser inteiro' })
  codgrupoprod?: number;

  /** Carga avulsa de uma marca. */
  @IsOptional()
  @IsString({ message: 'marca deve ser texto' })
  @MaxLength(100, { message: 'marca longa demais' })
  marca?: string;
}

/** Um só escopo por vez, e nunca junto de carga completa ou de saldo. */
export function montarEscopo(body: SincronizarEspelhoDto): EscopoCarga | undefined {
  const marca = body.marca?.trim();
  const escopos: EscopoCarga[] = [
    ...(body.codprod != null ? [{ codprod: body.codprod }] : []),
    ...(body.codgrupoprod != null ? [{ codgrupoprod: body.codgrupoprod }] : []),
    ...(marca ? [{ marca }] : []),
  ];
  if (escopos.length > 1) {
    throw new BadRequestException('Escolha um só escopo: produto, grupo ou marca.');
  }
  const escopo = escopos[0];
  if (escopo && (body.completa === true || body.estoque === true)) {
    throw new BadRequestException('O escopo não combina com carga completa ou de saldo.');
  }
  return escopo;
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
  @ApiOperation({ summary: 'Sincroniza agora, em segundo plano. completa: carga completa; estoque: relê o saldo; codprod/codgrupoprod/marca: carga avulsa do escopo.' })
  async sincronizar(@Body() body: SincronizarEspelhoDto) {
    const escopo = montarEscopo(body);
    return this.espelho.iniciar({
      completa: body?.completa === true,
      estoque: body?.estoque === true,
      escopo,
    });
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
