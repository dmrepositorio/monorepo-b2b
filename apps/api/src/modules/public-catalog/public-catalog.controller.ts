import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PublicCatalogService } from './public-catalog.service';
import { ExigeRecurso } from '../../common/licenca/recurso.decorator';
import { RECURSOS } from '../../common/licenca/recursos.catalog';

class PublicSearchDto {
  @IsOptional()
  @IsString({ message: 'Busca inválida' })
  @MinLength(2, { message: 'Busque por ao menos 2 caracteres' })
  @MaxLength(60, { message: 'Busca muito longa' })
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cursor inválido' })
  @Min(1, { message: 'Cursor inválido' })
  depois_de?: number;

  /** Opcional aqui: visitante não escolheu filial. Cai na do .env. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Empresa inválida' })
  @Min(1, { message: 'Empresa inválida' })
  codemp?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Categoria inválida' })
  @Min(1, { message: 'Categoria inválida' })
  codgrupoprod?: number;

  /** Só os produtos em promoção vigente — a página de ofertas. */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  promocao?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

class PublicDetailDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Empresa inválida' })
  @Min(1, { message: 'Empresa inválida' })
  codemp?: number;
}

/**
 * Sem `@RequirePermission`: é o catálogo aberto (sem preço e sem saldo), e o
 * `SessionGuard` deixa passar rota que não pede permissão nem autenticação.
 * A `X-API-KEY` continua obrigatória — o guard dela é global e não tem exceção
 * aqui. Mesmo quando um `Bearer` é enviado, a resposta pública nunca inclui
 * preço nem saldo de estoque.
 */
@ApiTags('public-catalog')
@ExigeRecurso(RECURSOS.CATALOGO_PUBLICO)
@Controller('public/products')
export class PublicCatalogController {
  constructor(private readonly publicCatalogService: PublicCatalogService) {}

  @Get()
  @ApiOperation({ summary: 'Catálogo público paginado, sem preço e sem saldo.' })
  async search(@Query() query: PublicSearchDto) {
    return this.publicCatalogService.search({
      termo: query.search,
      codemp: query.codemp,
      codgrupoprod: query.codgrupoprod,
      promocao: query.promocao,
      depoisDe: query.depois_de,
      limit: query.limit,
    });
  }

  @Get(':codprod/similares')
  @ApiOperation({ summary: 'Similares públicos (TGFPAL), sem preço e sem saldo.' })
  async similares(
    @Param('codprod', ParseIntPipe) codprod: number,
    @Query() query: PublicDetailDto,
  ) {
    return this.publicCatalogService.findSimilares({
      codprod,
      codemp: query.codemp,
    });
  }

  @Get(':codprod')
  @ApiOperation({ summary: 'Detalhe público do produto, sem preço e sem saldo.' })
  async findOne(
    @Param('codprod', ParseIntPipe) codprod: number,
    @Query() query: PublicDetailDto,
  ) {
    return this.publicCatalogService.findOne({
      codprod,
      codemp: query.codemp,
    });
  }
}
