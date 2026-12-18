import { Body, Controller, Delete, Get, Param, ParseIntPipe, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { NegotiationService } from './negotiation.service';

export class CondicaoPagamentoDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  prazo?: string | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Desconto máximo inválido' })
  @Min(0, { message: 'Desconto máximo inválido' })
  @Max(100, { message: 'Desconto máximo inválido' })
  desconto_maximo?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Valor máximo inválido' })
  @Min(0.01, { message: 'Valor máximo inválido' })
  @Max(999_999_999_999, { message: 'Valor máximo inválido' })
  valor_maximo?: number | null;
}

/**
 * Cadastro de condições de pagamento do B2B (painel): prazo, desconto máximo
 * e teto do total por negociação do ERP, no lugar dos campos AD_* da Social.
 */
@ApiTags('negotiations')
@ApiBearerAuth()
@RequirePermission(PERMISSOES.ADMIN_CONFIG_GERENCIAR)
@Controller('negotiations/condicoes')
export class CondicoesPagamentoController {
  constructor(private readonly service: NegotiationService) {}

  @Get()
  @ApiOperation({ summary: 'Condições de pagamento cadastradas no B2B.' })
  listar() {
    return this.service.listarCondicoes();
  }

  @Put(':codtipvenda')
  @ApiOperation({ summary: 'Grava a condição de pagamento de uma negociação ativa no ERP.' })
  salvar(
    @Param('codtipvenda', ParseIntPipe) codtipvenda: number,
    @Body() body: CondicaoPagamentoDto,
    @UsuarioLogado() usuario: Sessao,
  ) {
    return this.service.salvarCondicao(codtipvenda, body, usuario.id);
  }

  @Delete(':codtipvenda')
  @ApiOperation({ summary: 'Remove a condição de pagamento (volta ao padrão do ERP).' })
  remover(@Param('codtipvenda', ParseIntPipe) codtipvenda: number) {
    return this.service.removerCondicao(codtipvenda);
  }
}
