import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { ProductGroupService } from './product-group.service';

class ListGroupsDto {
  /** 1 = linha de veículo, 2 = categoria (padrão), 3 = sub, 4 = analítico. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Nível inválido' })
  @Min(1, { message: 'Nível inválido' })
  @Max(4, { message: 'Nível inválido' })
  grau?: number;

  /** Filhos de um nó — para navegar a árvore de cima para baixo. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Categoria inválida' })
  @Min(1, { message: 'Categoria inválida' })
  codgrupai?: number;

  /**
   * `false` devolve a árvore contábil crua do ERP, com serviço e despesa junto.
   * Serve para conferência; a loja nunca quer isso.
   */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value !== 'false' && value !== false)
  @IsBoolean({ message: 'Filtro inválido' })
  somente_catalogo?: boolean;
}

/**
 * Sem `@RequirePermission`: a árvore de categorias é pública, porque o
 * catálogo aberto navega por ela antes de qualquer login. A `X-API-KEY`
 * continua obrigatória — o guard dela é global.
 */
@ApiTags('product-groups')
@Controller('product-groups')
export class ProductGroupController {
  constructor(private readonly productGroupService: ProductGroupService) {}

  @Get()
  @ApiOperation({
    summary: 'Categorias de produto (TGFGRU). Padrão: GRAU 2.',
  })
  async list(@Query() query: ListGroupsDto) {
    return this.productGroupService.list({
      grau: query.grau,
      codgrupai: query.codgrupai,
      somenteCatalogo: query.somente_catalogo,
    });
  }
}
