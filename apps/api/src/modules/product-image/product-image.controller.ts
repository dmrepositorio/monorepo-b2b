import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
} from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProductImageService } from './product-image.service';
import { ErpFotosService } from './erp-fotos.service';

export class FotosErpDto {
  @IsBoolean()
  ativo!: boolean;
}
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { ExigeRecurso } from '../../common/licenca/recurso.decorator';
import { RECURSOS } from '../../common/licenca/recursos.catalog';

@ApiTags('product-images')
@ApiBearerAuth()
@RequirePermission(PERMISSOES.ADMIN_CATALOGO_GERENCIAR)
@Controller('product-images')
export class ProductImageController {
  constructor(
    private readonly productImageService: ProductImageService,
    private readonly erpFotos: ErpFotosService,
  ) {}

  @Get('status')
  @ApiOperation({ summary: 'Quantas fotos e produtos o índice tem hoje.' })
  async status() {
    return this.productImageService.status();
  }

  @Post('sync')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Varre o bucket e refaz o índice de fotos de produto.',
  })
  async sync() {
    return this.productImageService.sync();
  }

  @Get('erp')
  @ApiOperation({ summary: 'Cópia das fotos do cadastro do ERP: estado.' })
  async verErp() {
    return this.erpFotos.ver();
  }

  @Patch('erp')
  @ExigeRecurso(RECURSOS.FOTOS_SYNC)
  @ApiOperation({ summary: 'Liga ou desliga a cópia das fotos do ERP.' })
  async salvarErp(@Body() dto: FotosErpDto) {
    return this.erpFotos.definirAtivo(dto.ativo);
  }

  @Post('erp/sync')
  @ExigeRecurso(RECURSOS.FOTOS_SYNC)
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Copia agora, em segundo plano, as fotos do ERP.' })
  async copiarErp() {
    return this.erpFotos.iniciar();
  }
}
