import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { CatalogService } from './catalog.service';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { ExigeRecurso } from '../../common/licenca/recurso.decorator';
import { RECURSOS } from '../../common/licenca/recursos.catalog';

class PartsByVehicleDto {
  @IsString()
  @IsNotEmpty({ message: 'Informe a marca' })
  marca!: string;

  @IsString()
  @IsNotEmpty({ message: 'Informe o modelo' })
  modelo!: string;

  @IsOptional()
  @IsString()
  ano?: string;

  @ApiProperty({ description: 'CODEMP — o saldo de estoque é por empresa.' })
  @Type(() => Number)
  @IsInt({ message: 'Empresa inválida' })
  @Min(1, { message: 'Empresa inválida' })
  codemp!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

@ApiTags('catalog')
@ExigeRecurso(RECURSOS.BUSCA_VEICULO)
@RequirePermission(PERMISSOES.CATALOGO_VER)
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('parts')
  @ApiOperation({
    summary: 'Peças do veículo cruzadas com o estoque da Social.',
    description:
      'Cada peça do catálogo vem com os produtos equivalentes que temos e o ' +
      'saldo. Lista vazia em `produtos` = peça existe mas não trabalhamos com ela.',
  })
  async parts(@Query() query: PartsByVehicleDto) {
    return this.catalogService.partsForVehicle(query);
  }
}
