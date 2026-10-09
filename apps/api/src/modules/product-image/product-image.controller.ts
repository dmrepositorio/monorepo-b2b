import { Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProductImageService } from './product-image.service';
import { RequirePermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

@ApiTags('product-images')
@ApiBearerAuth()
@RequirePermission(PERMISSOES.ADMIN_CATALOGO_GERENCIAR)
@Controller('product-images')
export class ProductImageController {
  constructor(private readonly productImageService: ProductImageService) {}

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
}
