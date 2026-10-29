import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { NegotiationService } from './negotiation.service';
import {
  RequireAnyPermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { AcessoService } from '../../common/auth/acesso.service';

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
  constructor(
    private readonly negotiationService: NegotiationService,
    private readonly acesso: AcessoService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Todas as formas de pagamento ativas (TGFTPV), as do vendedor primeiro.',
  })
  async list(@Query() query: ListNegotiationsDto, @UsuarioLogado() usuario: Sessao) {
    // Só ordena pelas mais usadas do vendedor: fora do back office é sempre o
    // da sessão (para a empresa, o vendedor que a atende).
    return this.negotiationService.list(
      this.acesso.backOffice(usuario)
        ? query.seller_id
        : (usuario.codvendSessao ?? undefined),
    );
  }
}
