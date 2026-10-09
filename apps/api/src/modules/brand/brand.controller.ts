import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { BrandService } from './brand.service';

class ListBrandsDto {
  /** Filtra pelo nome da marca. Ausente = todas, já ordenadas por contagem. */
  @IsOptional()
  @IsString({ message: 'Busca inválida' })
  @MaxLength(60, { message: 'Busca muito longa' })
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limite inválido' })
  @Min(1, { message: 'Limite inválido' })
  @Max(1000, { message: 'Limite inválido' })
  limit?: number;
}

/**
 * Sem `@RequirePermission`: a facet de marcas é pública, porque o catálogo
 * aberto também filtra por marca antes de qualquer login. A `X-API-KEY`
 * continua obrigatória — o guard dela é global.
 */
@ApiTags('brands')
@Controller('brands')
export class BrandController {
  constructor(private readonly brandService: BrandService) {}

  @Get()
  @ApiOperation({
    summary: 'Marcas da TGFPRO com contagem de produtos ativos de revenda.',
  })
  async list(@Query() query: ListBrandsDto) {
    return this.brandService.list({
      search: query.search,
      limit: query.limit,
    });
  }
}
