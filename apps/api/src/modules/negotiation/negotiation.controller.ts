import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { NegotiationService } from './negotiation.service';
import { RequireAnyPermission } from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';

class ListNegotiationsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Vendedor inválido' })
  @Min(1, { message: 'Vendedor inválido' })
  seller_id?: number;

  /** Ignorado: a lista agora é sempre completa. Fica para não recusar app antigo. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

@ApiTags('negotiations')
@RequireAnyPermission(PERMISSOES.PEDIDOS_CRIAR, PERMISSOES.NEGOCIACOES_VER)
@Controller('negotiations')
export class NegotiationController {
  constructor(private readonly negotiationService: NegotiationService) {}

  @Get()
  @ApiOperation({
    summary: 'Todas as formas de pagamento ativas (TGFTPV), as do vendedor primeiro.',
  })
  async list(@Query() query: ListNegotiationsDto) {
    return this.negotiationService.list(query.seller_id);
  }
}
