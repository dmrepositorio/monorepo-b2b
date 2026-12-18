import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ComercialErpService } from '../erp-gateway/comercial-erp.service';
import { FreteService } from './frete.service';
import {
  RequirePermission,
  Sessao,
  UsuarioLogado,
} from '../../common/auth/session.decorator';
import { PERMISSOES } from '../admin/permissions.catalog';
import { AcessoService } from '../../common/auth/acesso.service';

class ListCarriersDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

class OpcoesFreteDto {
  @Type(() => Number)
  @IsInt({ message: 'Cliente inválido' })
  @Min(1, { message: 'Cliente inválido' })
  codparc!: number;

  /** Cidade de entrega escolhida; sem ela, a do cadastro do cliente. */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Cidade inválida' })
  @Min(1, { message: 'Cidade inválida' })
  codcid?: number;

  /** Total do carrinho: decide CIF/FOB e o pedido mínimo da transportadora. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Total inválido' })
  @Min(0, { message: 'Total inválido' })
  total?: number;
}

/**
 * Transportadoras do ERP para o pedido.
 *
 * Busca e não lista fixa: são ~610 ativas, e o seletor filtra enquanto o
 * cliente digita. Sem escolha, o ERP usa a do cadastro do cliente.
 */
@ApiTags('carriers')
@RequirePermission(PERMISSOES.PEDIDOS_CRIAR)
@Controller('carriers')
export class CarrierController {
  constructor(
    private readonly erp: ComercialErpService,
    private readonly frete: FreteService,
    private readonly acesso: AcessoService,
  ) {}

  /**
   * As opções de entrega do cliente: as transportadoras das regras de frete
   * do B2B que atendem a cidade dele e o total do carrinho, cada uma com o
   * frete e quem paga.
   */
  @Get('opcoes')
  @ApiOperation({
    summary: 'Transportadoras que atendem a cidade do cliente, com frete pelas regras do B2B.',
  })
  async opcoes(@Query() query: OpcoesFreteDto, @UsuarioLogado() usuario: Sessao) {
    const codparc = await this.acesso.cliente(usuario, query.codparc);
    return this.frete.opcoes(codparc, query.total ?? 0, query.codcid);
  }

  @Get()
  @ApiOperation({ summary: 'Transportadoras ativas (Parceiro com TRANSPORTADORA = S).' })
  async list(@Query() query: ListCarriersDto) {
    return this.erp.buscarTransportadoras(query.search?.trim() ?? '', query.limit ?? 30);
  }
}
